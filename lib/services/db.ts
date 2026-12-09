import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  writeBatch,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
  arrayUnion,
  deleteDoc,
} from "firebase/firestore";
import { db, firebaseConfig } from "@/lib/firebase";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signOut as firebaseSignOut } from "firebase/auth";

let currentTenantId = "arogya";

export function setCurrentTenantId(tenantId?: string) {
  currentTenantId = tenantId && tenantId.trim() ? tenantId : "arogya";
}

export function getCurrentTenantId(): string {
  return currentTenantId;
}

function getPosterRequestDocId(dateString: string): string {
  return currentTenantId === "arogya" ? dateString : `${currentTenantId}_${dateString}`;
}

function matchesTenant(data: any): boolean {
  if (currentTenantId === "arogya") {
    return !data?.tenantId || data.tenantId === "arogya";
  }
  return data?.tenantId === currentTenantId;
}

export interface Department {
  id: string;
  nameEnglish: string;
  nameMalayalamUnicode: string;
  nameMalayalamMVM?: string; // Phase 2: MVM conversion string
  displayOrder: number;
  isActive: boolean;
  aliases?: string[]; // Phase 4: aliases for bulk schedule import
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Doctor {
  id: string;
  departmentId: string;
  nameEnglish: string;
  nameMalayalamUnicode: string;
  nameMalayalamMVM?: string; // Phase 2: MVM Name
  qualificationEnglish: string;
  qualificationMalayalamUnicode: string;
  qualificationMalayalamMVM?: string; // Phase 2: MVM Qualification
  isActive: boolean;
  aliases?: string[]; // Phase 4: aliases for bulk schedule import
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ScheduleItem {
  id: string;
  doctorId: string | null;
  departmentId: string;
  startTime: string;
  endTime: string;
  displayOrder: number;
  itemType: "doctor" | "fixed_service";
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  // UI helper fields (joined on demand)
  doctorNameEnglish?: string;
  doctorQualificationEnglish?: string;
  doctorNameMalayalamUnicode?: string;
  doctorNameMalayalamMVM?: string;
  doctorQualificationMalayalamUnicode?: string;
  doctorQualificationMalayalamMVM?: string;
  departmentNameEnglish?: string;
  departmentNameMalayalamUnicode?: string;
  departmentNameMalayalamMVM?: string;
}

export interface PosterRequest {
  date: string; // YYYY-MM-DD
  status: "draft" | "submitted" | "processing" | "completed";
  createdBy: string;
  doctorCount?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  showPhysiotherapy?: boolean;
  scheduleItems?: ScheduleItem[];
  inputMethod?: "manual" | "bulk_import"; // Phase 4 metadata
  generatedPoster?: {
    storagePath: string;
    downloadUrl: string;
    version: number;
    generatedByUid: string;
    generatedAt: Timestamp;
  };
  posterVersions?: Array<{
    version: number;
    storagePath: string;
    downloadUrl: string;
    generatedByUid: string;
    generatedAt: Timestamp;
  }>;
  customDateString?: string; // custom date string override to print on the poster
  // UI helper field
  createdByName?: string;
}

export interface StaffUserProfile {
  uid: string;
  name: string;
  email: string;
  role: "staff" | "designer" | "superadmin";
  isActive: boolean;
  isDeleted?: boolean;
  tenantId?: string;
  posterLayout?: "v1" | "v2";
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// 1. Fetch active departments ordered by displayOrder (Staff Portal)
export async function fetchActiveDepartments(): Promise<Department[]> {
  const q = query(
    collection(db, "departments"),
    where("isActive", "==", true)
  );
  const querySnapshot = await getDocs(q);
  const depts = querySnapshot.docs
    .filter((docSnap) => matchesTenant(docSnap.data()))
    .map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Department[];

  // Sort in memory to avoid requiring a composite Firestore index
  return depts.sort((a, b) => a.displayOrder - b.displayOrder);
}

// 2. Fetch all departments (Designer Portal)
export async function fetchAllDepartments(): Promise<Department[]> {
  const q = query(
    collection(db, "departments")
  );
  const querySnapshot = await getDocs(q);
  const depts = querySnapshot.docs
    .filter((docSnap) => matchesTenant(docSnap.data()))
    .map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Department[];

  // Sort in memory to avoid requiring a composite Firestore index
  return depts.sort((a, b) => a.displayOrder - b.displayOrder);
}

// 3. Fetch active doctors, optionally filtered by department (Staff Portal)
export async function fetchActiveDoctors(departmentId?: string): Promise<Doctor[]> {
  let q = query(
    collection(db, "doctors"),
    where("isActive", "==", true)
  );
  if (departmentId) {
    q = query(
      collection(db, "doctors"),
      where("isActive", "==", true),
      where("departmentId", "==", departmentId)
    );
  }
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs
    .filter((docSnap) => matchesTenant(docSnap.data()))
    .map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Doctor[];
}

// 4. Fetch all doctors (Designer Portal)
export async function fetchAllDoctors(departmentId?: string): Promise<Doctor[]> {
  let q = query(collection(db, "doctors"));
  if (departmentId) {
    q = query(
      collection(db, "doctors"),
      where("departmentId", "==", departmentId)
    );
  }
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs
    .filter((docSnap) => matchesTenant(docSnap.data()))
    .map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Doctor[];
}

// 5. Save/Update department
export async function saveDepartment(
  id: string,
  data: Partial<Omit<Department, "id" | "createdAt" | "updatedAt">>
): Promise<string> {
  const finalId = id || `dept_${currentTenantId}_${Date.now()}`;
  const docRef = doc(db, "departments", finalId);
  const docSnap = await getDoc(docRef);
  const isExisting = docSnap.exists();

  const nameEng = (data.nameEnglish || data.nameMalayalamUnicode || "").trim();
  const nameMal = (data.nameMalayalamUnicode || data.nameEnglish || "").trim();
  const nameMVM = (data.nameMalayalamMVM || "").trim();
  const order = typeof data.displayOrder === "number" && !isNaN(data.displayOrder) ? data.displayOrder : 99;

  await setDoc(docRef, {
    tenantId: currentTenantId,
    nameEnglish: nameEng,
    nameMalayalamUnicode: nameMal,
    nameMalayalamMVM: nameMVM,
    displayOrder: order,
    isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
    aliases: data.aliases || [],
    updatedAt: serverTimestamp(),
    ...(isExisting ? {} : { createdAt: serverTimestamp() }),
  }, { merge: true });

  return finalId;
}

// 6. Save/Update doctor
export async function saveDoctor(
  id: string,
  data: Partial<Omit<Doctor, "id" | "createdAt" | "updatedAt">>
): Promise<string> {
  const finalId = id || `doc_${currentTenantId}_${Date.now()}`;
  const docRef = doc(db, "doctors", finalId);
  const docSnap = await getDoc(docRef);
  const isExisting = docSnap.exists();

  const nameEng = (data.nameEnglish || data.nameMalayalamUnicode || "").trim();
  const nameMal = (data.nameMalayalamUnicode || data.nameEnglish || "").trim();
  const nameMVM = (data.nameMalayalamMVM || "").trim();
  const qualEng = (data.qualificationEnglish || "").trim();
  const qualMal = (data.qualificationMalayalamUnicode || qualEng || "").trim();
  const qualMVM = (data.qualificationMalayalamMVM || "").trim();

  await setDoc(docRef, {
    tenantId: currentTenantId,
    departmentId: data.departmentId || "",
    nameEnglish: nameEng,
    nameMalayalamUnicode: nameMal,
    nameMalayalamMVM: nameMVM,
    qualificationEnglish: qualEng,
    qualificationMalayalamUnicode: qualMal,
    qualificationMalayalamMVM: qualMVM,
    isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
    aliases: data.aliases || [],
    updatedAt: serverTimestamp(),
    ...(isExisting ? {} : { createdAt: serverTimestamp() }),
  }, { merge: true });

  return finalId;
}

// 7. Check if a department contains active doctors
export async function hasActiveDoctors(departmentId: string): Promise<boolean> {
  const q = query(
    collection(db, "doctors"),
    where("departmentId", "==", departmentId),
    where("isActive", "==", true)
  );
  const querySnapshot = await getDocs(q);
  return querySnapshot.size > 0;
}

// 8. Prevent duplicate department names
export async function checkDepartmentNameDuplicate(
  nameEnglish: string,
  excludeId?: string
): Promise<boolean> {
  const q = query(
    collection(db, "departments"),
    where("nameEnglish", "==", nameEnglish.trim())
  );
  const querySnapshot = await getDocs(q);
  const tenantDocs = querySnapshot.docs.filter((d) => matchesTenant(d.data()));
  if (tenantDocs.length === 0) return false;

  if (excludeId) {
    return tenantDocs.some((doc) => doc.id !== excludeId);
  }
  return true;
}

// 9. Fetch staff users (excluding designers for security, or fetch all users)
export async function fetchStaffUsers(): Promise<StaffUserProfile[]> {
  const q = query(
    collection(db, "users"),
    orderBy("createdAt", "desc")
  );
  const querySnapshot = await getDocs(q);
  const users = querySnapshot.docs.map((doc) => ({
    uid: doc.id,
    ...doc.data(),
  })) as StaffUserProfile[];

  return users.filter((u) => u.name !== "Temp Seed Admin" && u.uid !== "temp_seed_admin");
}

// 10. Update user active status
export async function updateUserActiveStatus(userId: string, isActive: boolean): Promise<void> {
  const docRef = doc(db, "users", userId);
  await updateDoc(docRef, {
    isActive,
    updatedAt: serverTimestamp(),
  });
}

// 11. Fetch a single poster request and its subcollection scheduleItems
export async function fetchPosterRequestWithItems(
  dateString: string
): Promise<PosterRequest | null> {
  const docId = getPosterRequestDocId(dateString);
  const docRef = doc(db, "posterRequests", docId);
  const docSnap = await getDoc(docRef);

  if (!docSnap.exists()) {
    return null;
  }

  const requestData = docSnap.data() as Omit<PosterRequest, "scheduleItems">;

  // Fetch subcollection scheduleItems
  const itemsSnap = await getDocs(
    query(
      collection(db, "posterRequests", docId, "scheduleItems"),
      orderBy("displayOrder", "asc")
    )
  );

  const scheduleItems = itemsSnap.docs.map((itemDoc) => ({
    id: itemDoc.id,
    ...itemDoc.data(),
  })) as ScheduleItem[];

  return {
    ...requestData,
    scheduleItems,
  };
}

// 12. Save/Update poster request and schedule items in a transaction batch
export async function savePosterRequest(
  dateString: string,
  userId: string,
  status: "draft" | "submitted" | "processing" | "completed",
  scheduleItems: Omit<ScheduleItem, "id" | "createdAt" | "updatedAt">[],
  showPhysiotherapy?: boolean,
  inputMethod?: "manual" | "bulk_import",
  customDateString?: string
): Promise<void> {
  const batch = writeBatch(db);
  const docId = getPosterRequestDocId(dateString);
  const requestRef = doc(db, "posterRequests", docId);

  // Check if request already exists to retain its createdAt
  const requestSnap = await getDoc(requestRef);
  const isExisting = requestSnap.exists();

  batch.set(requestRef, {
    tenantId: currentTenantId,
    date: dateString,
    status,
    createdBy: userId,
    updatedAt: serverTimestamp(),
    doctorCount: scheduleItems.filter((i) => i.itemType === "doctor").length,
    showPhysiotherapy: showPhysiotherapy !== undefined ? showPhysiotherapy : true,
    inputMethod: inputMethod || "manual",
    customDateString: customDateString || null,
    ...(isExisting ? {} : { createdAt: serverTimestamp() }),
  }, { merge: true });

  // Delete all existing schedule items first to perform a clean overwrite
  if (isExisting) {
    const existingItemsSnap = await getDocs(
      collection(db, "posterRequests", docId, "scheduleItems")
    );
    existingItemsSnap.docs.forEach((itemDoc) => {
      batch.delete(itemDoc.ref);
    });
  }

  // Insert new schedule items
  scheduleItems.forEach((item, index) => {
    const itemRef = doc(collection(db, "posterRequests", docId, "scheduleItems"));
    batch.set(itemRef, {
      ...item,
      displayOrder: index, // maintain current reordered position
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await batch.commit();
}

// Helper to calculate age in days from YYYY-MM-DD
function getDaysOld(dateStr: string): number {
  if (!dateStr) return 0;
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || isNaN(parts[0])) return 0;
  const reqDate = new Date(parts[0], parts[1] - 1, parts[2]);
  reqDate.setHours(0, 0, 0, 0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return Math.floor((today.getTime() - reqDate.getTime()) / (1000 * 60 * 60 * 24));
}

// 13. Fetch poster requests history (staff view, or all history)
export async function fetchPosterRequestsHistory(): Promise<Omit<PosterRequest, "scheduleItems">[]> {
  const q = query(
    collection(db, "posterRequests"),
    orderBy("date", "desc")
  );
  const querySnapshot = await getDocs(q);
  const allRequests = querySnapshot.docs
    .filter((d) => matchesTenant(d.data()))
    .map((doc) => doc.data()) as Omit<PosterRequest, "scheduleItems">[];

  const toDeleteDates = new Set<string>();
  const activeRequests: Omit<PosterRequest, "scheduleItems">[] = [];

  allRequests.forEach((req) => {
    const daysOld = getDaysOld(req.date);
    if (daysOld > 7) {
      toDeleteDates.add(req.date);
    } else {
      activeRequests.push(req);
    }
  });

  if (activeRequests.length > 7) {
    const excess = activeRequests.slice(7);
    excess.forEach((req) => toDeleteDates.add(req.date));
  }

  if (toDeleteDates.size > 0) {
    Array.from(toDeleteDates).forEach((dateStr) => {
      deletePosterRequest(dateStr).catch((err) =>
        console.error(`Auto-delete request for ${dateStr} failed:`, err)
      );
    });
  }

  return activeRequests.slice(0, 7);
}

// 14. Fetch all poster requests (Designer Portal) joined with user names and auto-pruned
export async function fetchAllPosterRequests(): Promise<Omit<PosterRequest, "scheduleItems">[]> {
  const q = query(
    collection(db, "posterRequests"),
    orderBy("date", "desc")
  );
  const querySnapshot = await getDocs(q);
  const rawRequests = querySnapshot.docs
    .filter((d) => matchesTenant(d.data()))
    .map((doc) => doc.data()) as Omit<PosterRequest, "scheduleItems">[];

  // 1. Identify requests to delete:
  // - Any request older than 7 days (> 7 days from today)
  // - Keep at most 7 requests at a time
  const toDeleteDates = new Set<string>();
  const activeRequests: Omit<PosterRequest, "scheduleItems">[] = [];

  rawRequests.forEach((req) => {
    const daysOld = getDaysOld(req.date);
    if (daysOld > 7) {
      toDeleteDates.add(req.date);
    } else {
      activeRequests.push(req);
    }
  });

  // Cap at 7 requests maximum at a time
  if (activeRequests.length > 7) {
    const excess = activeRequests.slice(7);
    excess.forEach((req) => toDeleteDates.add(req.date));
  }

  // Auto-delete expired/excess requests from Firestore
  if (toDeleteDates.size > 0) {
    Array.from(toDeleteDates).forEach((dateStr) => {
      deletePosterRequest(dateStr).catch((err) =>
        console.error(`Auto-delete request for ${dateStr} failed:`, err)
      );
    });
  }

  const keptRequests = activeRequests.slice(0, 7);

  // Fetch user profiles to join creator names
  const usersMap: { [uid: string]: string } = {};
  const usersSnap = await getDocs(collection(db, "users"));
  usersSnap.docs.forEach((udoc) => {
    usersMap[udoc.id] = udoc.data().name || "Unknown Staff";
  });

  return keptRequests.map((req) => {
    let name = usersMap[req.createdBy] || "Unknown Staff";
    if (name === "Temp Seed Admin") {
      name = "System Admin";
    }
    return {
      ...req,
      createdByName: name,
    };
  });
}

// 15. Update poster request status
export async function updatePosterRequestStatus(
  dateString: string,
  status: "draft" | "submitted" | "processing" | "completed"
): Promise<void> {
  const docRef = doc(db, "posterRequests", getPosterRequestDocId(dateString));
  await updateDoc(docRef, {
    status,
    updatedAt: serverTimestamp(),
  });
}

// Delete a poster request and its subcollection scheduleItems
export async function deletePosterRequest(dateString: string): Promise<void> {
  const batch = writeBatch(db);
  const docId = getPosterRequestDocId(dateString);
  const requestRef = doc(db, "posterRequests", docId);

  // Delete all subcollection schedule items
  const itemsSnap = await getDocs(
    collection(db, "posterRequests", docId, "scheduleItems")
  );
  itemsSnap.docs.forEach((itemDoc) => {
    batch.delete(itemDoc.ref);
  });

  // Delete parent document
  batch.delete(requestRef);

  await batch.commit();
}

// 17. Save generated poster metadata to poster request
export async function saveGeneratedPosterMetadata(
  dateString: string,
  storagePath: string,
  downloadUrl: string,
  version: number,
  generatedByUid: string
): Promise<void> {
  const docRef = doc(db, "posterRequests", getPosterRequestDocId(dateString));
  await updateDoc(docRef, {
    generatedPoster: {
      storagePath,
      downloadUrl,
      version,
      generatedByUid,
      generatedAt: serverTimestamp(),
    },
    posterVersions: arrayUnion({
      version,
      storagePath,
      downloadUrl,
      generatedByUid,
      generatedAt: Timestamp.now(),
    }),
    updatedAt: serverTimestamp(),
  });
}

// 16. Seed database with dummy departments and doctors (updated with MVM fields for testing)
export async function seedDatabase(): Promise<boolean> {
  try {
    const batch = writeBatch(db);

    // List of departments to seed
    const depts = [
      { id: "dept_general_medicine", nameEnglish: "General Medicine", nameMalayalamUnicode: "ജനറൽ മെഡിസിൻ", nameMalayalamMVM: "PÈW¬ saUnkn³", displayOrder: 1, isActive: true, aliases: [] },
      { id: "dept_cardiology", nameEnglish: "Cardiology", nameMalayalamUnicode: "കാർഡിയോളജി", nameMalayalamMVM: "ImÀUntbmfPn", displayOrder: 2, isActive: true, aliases: [] },
      { id: "dept_dental", nameEnglish: "Dental", nameMalayalamUnicode: "ദന്തവിഭാഗം", nameMalayalamMVM: "Z´hn`mKw", displayOrder: 3, isActive: true, aliases: ["ദന്തരോഗ വിഭാഗം", "ദന്ത വിഭാഗം"] },
      { id: "dept_ent", nameEnglish: "ENT", nameMalayalamUnicode: "ഇ.എൻ.ടി വിഭാഗം", nameMalayalamMVM: "", displayOrder: 4, isActive: true, aliases: [] },
      { id: "dept_orthopaedics", nameEnglish: "Orthopaedics", nameMalayalamUnicode: "ഓർത്തോപീഡിക്സ്", nameMalayalamMVM: "t\mÀt¯m]oUnIvkv", displayOrder: 5, isActive: true, aliases: [] },
      { id: "dept_general_op", nameEnglish: "General OP", nameMalayalamUnicode: "ജനറൽ ഒ.പി", nameMalayalamMVM: "PÈW¬ OP", displayOrder: 6, isActive: true, aliases: ["ജനറൽ OP", "ജനറൽ ഒ പി", "ജനറൽ ഒ.പി."] },
      { id: "dept_paediatric_dentistry", nameEnglish: "Paediatric Dentistry", nameMalayalamUnicode: "ശിശു ദന്ത ചികിത്സ വിഭാഗം", nameMalayalamMVM: "inip Z´ NnInÕm hn`mKw", displayOrder: 7, isActive: true, aliases: ["ശിശുദന്തചികിത്സാവിഭാഗം"] },
      { id: "dept_orthodontics", nameEnglish: "Orthodontics", nameMalayalamUnicode: "ദന്ത ക്രമീകരണ വിഭാഗം", nameMalayalamMVM: "Z´ {IaoIcW hn`mKw", displayOrder: 8, isActive: true, aliases: ["ദന്തക്രമീകരണവിഭാഗം"] },
      { id: "dept_physiotherapy", nameEnglish: "Physiotherapy & Rehabilitation", nameMalayalamUnicode: "ഫിസിയോതെറാപി & റിഹാബിലിറ്റേഷൻ", nameMalayalamMVM: "^nkntbmsXdm]n & dnlm_nentäj³", displayOrder: 99, isActive: true, aliases: [] },
    ];

    // Seed departments
    depts.forEach((d) => {
      const docRef = doc(db, "departments", d.id);
      batch.set(docRef, {
        nameEnglish: d.nameEnglish,
        nameMalayalamUnicode: d.nameMalayalamUnicode,
        nameMalayalamMVM: d.nameMalayalamMVM,
        displayOrder: d.displayOrder,
        isActive: d.isActive,
        aliases: d.aliases,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    // List of doctors to seed
    const docs = [
      // General Medicine (MVM Ready)
      {
        id: "doc_rahul_krishnan",
        departmentId: "dept_general_medicine",
        nameEnglish: "Dr. Rahul Krishnan",
        nameMalayalamUnicode: "ഡോ. രാഹുൽ കൃഷ്ണൻ",
        nameMalayalamMVM: "tUm. cmlp¬ IrjvW³",
        qualificationEnglish: "MD (General Medicine)",
        qualificationMalayalamUnicode: "എം.ഡി (ജനറൽ മെഡിസിൻ)",
        qualificationMalayalamMVM: "Fw.Un. (PÈW¬ saUnkn³)",
        isActive: true,
        aliases: []
      },
      // General Medicine (MVM Missing)
      {
        id: "doc_anjali_menon",
        departmentId: "dept_general_medicine",
        nameEnglish: "Dr. Anjali Menon",
        nameMalayalamUnicode: "ഡോ. അഞ്ജലി മേനോൻ",
        nameMalayalamMVM: "", // Name MVM missing
        qualificationEnglish: "MBBS, DNB",
        qualificationMalayalamUnicode: "എം.ബി.ബി.എസ്, ഡി.എൻ.ബി",
        qualificationMalayalamMVM: "", // Qualification MVM missing
        isActive: true,
        aliases: []
      },

      // Cardiology (MVM Ready)
      {
        id: "doc_thomas_mathew",
        departmentId: "dept_cardiology",
        nameEnglish: "Dr. Thomas Mathew",
        nameMalayalamUnicode: "ഡോ. തോമസ് മാത്യു",
        nameMalayalamMVM: "tUm. tXmwk v amXyq",
        qualificationEnglish: "MD, DM (Cardiology)",
        qualificationMalayalamUnicode: "എം.ഡി, ഡി.എം (കാർഡിയോളജി)",
        qualificationMalayalamMVM: "Fw.Un, Un.Fw (ImÀUntbmfPn)",
        isActive: true,
        aliases: []
      },
      {
        id: "doc_priya_nair",
        departmentId: "dept_cardiology",
        nameEnglish: "Dr. Priya Nair",
        nameMalayalamUnicode: "ഡോ. പ്രിയ നായർ",
        nameMalayalamMVM: "tUm. ]n vb \mbÀ",
        qualificationEnglish: "MD, DNB (Cardiology)",
        qualificationMalayalamUnicode: "എം.ഡി, ഡി.എൻ.ബി (കാർഡിയോളജി)",
        qualificationMalayalamMVM: "Fw.Un, UnF³_n (ImÀUntbmfPn)",
        isActive: true,
        aliases: []
      },

      // Dental (MVM Ready)
      {
        id: "doc_manoj_joseph",
        departmentId: "dept_dental",
        nameEnglish: "Dr. Manoj Joseph",
        nameMalayalamUnicode: "ഡോ. മനോജ് ജോസഫ്",
        nameMalayalamMVM: "tUm. at\mPv tPmk^v",
        qualificationEnglish: "MDS (Orthodontics)",
        qualificationMalayalamUnicode: "എം.ഡി.എസ് (ഓർത്തോഡോൺടിക്സ്)",
        qualificationMalayalamMVM: "Fw.Un.Fkv (t\mÀt¯mUfâIvkv)",
        isActive: true,
        aliases: []
      },
      {
        id: "doc_swapna_roy",
        departmentId: "dept_dental",
        nameEnglish: "Dr. Swapna Roy",
        nameMalayalamUnicode: "ഡോ. സ്വപ്ന റോയ്",
        nameMalayalamMVM: "", // missing
        qualificationEnglish: "BDS",
        qualificationMalayalamUnicode: "ബി.ഡി.എസ്",
        qualificationMalayalamMVM: "", // missing
        isActive: true,
        aliases: []
      },

      // ENT (MVM Ready)
      {
        id: "doc_harish_kumar",
        departmentId: "dept_ent",
        nameEnglish: "Dr. Harish Kumar",
        nameMalayalamUnicode: "ഡോ. ഹരീഷ് കുമാർ",
        nameMalayalamMVM: "tUm. lcojv I amÀ",
        qualificationEnglish: "MS, DLO (ENT)",
        qualificationMalayalamUnicode: "എം.എസ്, ഡി.എൽ.ഒ (ഇ.എൻ.ടി)",
        qualificationMalayalamMVM: "Fw.Fkv, Un.F¬.H (C.F³.Sn)",
        isActive: true,
        aliases: []
      },

      // Orthopaedics (MVM Ready)
      {
        id: "doc_vivek_chandran",
        departmentId: "dept_orthopaedics",
        nameEnglish: "Dr. Vivek Chandran",
        nameMalayalamUnicode: "ഡോ. വിവേക് ചന്ദ്രൻ",
        nameMalayalamMVM: "tUm. hnthi v N{µ³",
        qualificationEnglish: "MS (Ortho)",
        qualificationMalayalamUnicode: "എം.എസ് (ഓർത്തോ)",
        qualificationMalayalamMVM: "Fw.Fkv (HmtÀ¯m)",
        isActive: true,
        aliases: []
      },
      // Inactive doctor for validation testing
      {
        id: "doc_sandeep_pillai",
        departmentId: "dept_orthopaedics",
        nameEnglish: "Dr. Sandeep Pillai (INACTIVE)",
        nameMalayalamUnicode: "ഡോ. സന്ദീപ് പിള്ള",
        nameMalayalamMVM: "",
        qualificationEnglish: "MS, MCh (Ortho)",
        qualificationMalayalamUnicode: "എം.എസ്, എം.സി.എച്ച് (ഓർത്തോ)",
        qualificationMalayalamMVM: "",
        isActive: false,
        aliases: []
      },

      // General OP (New for Bulk Schedule Import testing)
      {
        id: "doc_mabel_john",
        departmentId: "dept_general_op",
        nameEnglish: "Dr. Mabel John",
        nameMalayalamUnicode: "ഡോ. മേബിൾ ജോൺ",
        nameMalayalamMVM: "tUm. ta_nÄ tPm¬",
        qualificationEnglish: "MBBS",
        qualificationMalayalamUnicode: "എം.ബി.ബി.എസ്",
        qualificationMalayalamMVM: "Fw._n._n.Fkv",
        isActive: true,
        aliases: ["മേബിൾ ജോൺ", "മേബിൾ"]
      },
      {
        id: "doc_sujeesh_b_raj",
        departmentId: "dept_general_op",
        nameEnglish: "Dr. Sujeesh B Raj",
        nameMalayalamUnicode: "ഡോ. സുജീഷ് ബി രാജ്",
        nameMalayalamMVM: "tUm. kpPojv _n cmPv",
        qualificationEnglish: "MBBS",
        qualificationMalayalamUnicode: "എം.ബി.ബി.എസ്",
        qualificationMalayalamMVM: "Fw._n._n.Fkv",
        isActive: true,
        aliases: ["സുജീഷ് ബി രാജ്", "സുജീഷ്"]
      },

      // Dental (Additional New for Bulk Schedule Import testing)
      {
        id: "doc_muhammad_sajid",
        departmentId: "dept_dental",
        nameEnglish: "Dr. Muhammad Sajid",
        nameMalayalamUnicode: "ഡോ. മുഹമ്മദ് സാജിദ്",
        nameMalayalamMVM: "tUm. apl½Zv kmpPnZv",
        qualificationEnglish: "BDS (Dental Surgeon)",
        qualificationMalayalamUnicode: "ബി.ഡി.എസ് (ഡെന്റൽ സർജൻ)",
        qualificationMalayalamMVM: "_n.Un.Fkv",
        isActive: true,
        aliases: ["മുഹമ്മദ് സാജിദ്", "സാജിദ്"]
      },

      // Paediatric Dentistry (New for Bulk Schedule Import testing)
      {
        id: "doc_aparna",
        departmentId: "dept_paediatric_dentistry",
        nameEnglish: "Dr. Aparna",
        nameMalayalamUnicode: "ഡോ. അപർണ",
        nameMalayalamMVM: "tUm. A]À®",
        qualificationEnglish: "BDS, MDS",
        qualificationMalayalamUnicode: "ബി.ഡി.എസ്, എം.ഡി.എസ്",
        qualificationMalayalamMVM: "_n.Un.Fkv, Fw.Un.Fkv",
        isActive: true,
        aliases: ["അപർണ"]
      },

      // Orthodontics (New for Bulk Schedule Import testing)
      {
        id: "doc_moosa",
        departmentId: "dept_orthodontics",
        nameEnglish: "Dr. Moosa",
        nameMalayalamUnicode: "ഡോ. മൂസ",
        nameMalayalamMVM: "tUm. aqkm",
        qualificationEnglish: "BDS, MDS",
        qualificationMalayalamUnicode: "ബി.ഡി.എസ്, എം.ഡി.എസ്",
        qualificationMalayalamMVM: "_n.Un.Fkv, Fw.Un.Fkv",
        isActive: true,
        aliases: ["മൂസ"]
      },
    ];

    // Seed doctors
    docs.forEach((docData) => {
      const docRef = doc(db, "doctors", docData.id);
      batch.set(docRef, {
        departmentId: docData.departmentId,
        nameEnglish: docData.nameEnglish,
        nameMalayalamUnicode: docData.nameMalayalamUnicode,
        nameMalayalamMVM: docData.nameMalayalamMVM,
        qualificationEnglish: docData.qualificationEnglish,
        qualificationMalayalamUnicode: docData.qualificationMalayalamUnicode,
        qualificationMalayalamMVM: docData.qualificationMalayalamMVM,
        isActive: docData.isActive,
        aliases: docData.aliases,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    return true;
  } catch (error) {
    console.error("Failed to seed database:", error);
    return false;
  }
}

// 15. Clear all doctors and departments from the database (scoped to active tenant)
export async function clearDoctorsAndDepartments(): Promise<void> {
  const batch = writeBatch(db);

  const docsSnapshot = await getDocs(collection(db, "doctors"));
  docsSnapshot.docs.forEach((d) => {
    if (matchesTenant(d.data())) {
      batch.delete(d.ref);
    }
  });

  const deptsSnapshot = await getDocs(collection(db, "departments"));
  deptsSnapshot.docs.forEach((d) => {
    if (matchesTenant(d.data())) {
      batch.delete(d.ref);
    }
  });

  await batch.commit();
}

// 16. Save date position and layout settings for the poster template
export async function savePosterSettings(settings: { datePositionX?: number, datePositionY?: number, posterLayout?: "v1" | "v2" }): Promise<void> {
  const settingsId = currentTenantId === "arogya" ? "poster" : `poster_${currentTenantId}`;
  const docRef = doc(db, "settings", settingsId);
  await setDoc(docRef, settings, { merge: true });
}

// 17. Fetch date position and layout settings for the poster template
export async function fetchPosterSettings(): Promise<{ datePositionX: number, datePositionY: number, posterLayout: "v1" | "v2" }> {
  const settingsId = currentTenantId === "arogya" ? "poster" : `poster_${currentTenantId}`;
  const docRef = doc(db, "settings", settingsId);
  const snap = await getDoc(docRef);
  if (snap.exists()) {
    const data = snap.data();
    return {
      datePositionX: typeof data.datePositionX === "number" ? data.datePositionX : 80,
      datePositionY: typeof data.datePositionY === "number" ? data.datePositionY : 80,
      posterLayout: data.posterLayout === "v1" ? "v1" : "v2",
    };
  }
  return { datePositionX: 80, datePositionY: 80, posterLayout: "v2" };
}

// --- SUPER ADMIN USER MANAGEMENT ---

export async function fetchAllUsers(): Promise<StaffUserProfile[]> {
  const q = query(collection(db, "users"));
  const snap = await getDocs(q);
  const list = snap.docs
    .map((d) => ({
      uid: d.id,
      ...d.data(),
    }))
    .filter((u: any) => !u.isDeleted) as StaffUserProfile[];
  return list.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}

export async function updateUserAccess(uid: string, isActive: boolean): Promise<void> {
  const docRef = doc(db, "users", uid);
  await updateDoc(docRef, {
    isActive,
    updatedAt: serverTimestamp(),
  });
}

export async function updateUserPosterLayout(uid: string, posterLayout: "v1" | "v2"): Promise<void> {
  const docRef = doc(db, "users", uid);
  await updateDoc(docRef, {
    posterLayout,
    updatedAt: serverTimestamp(),
  });
}

export async function createHospitalUser(params: {
  name: string;
  email: string;
  password: string;
  role: "designer" | "staff";
  posterLayout: "v1" | "v2";
}): Promise<string> {
  const appName = `SecondaryUserCreator_${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      params.email.trim(),
      params.password
    );
    const newUid = cred.user.uid;
    await setDoc(doc(db, "users", newUid), {
      uid: newUid,
      name: params.name.trim(),
      email: params.email.trim().toLowerCase(),
      role: params.role,
      isActive: true,
      tenantId: newUid, // Isolated workspace: starts with 0 doctors and 0 departments
      posterLayout: params.posterLayout,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await firebaseSignOut(secondaryAuth);
    return newUid;
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function deleteHospitalUser(uid: string): Promise<void> {
  // Mark user profile deleted so they cannot re-auto-provision on next login
  await setDoc(
    doc(db, "users", uid),
    {
      isDeleted: true,
      isActive: false,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Also clean up any isolated tenant data belonging to this user
  const batch = writeBatch(db);
  const docsSnap = await getDocs(query(collection(db, "doctors"), where("tenantId", "==", uid)));
  docsSnap.docs.forEach((d) => batch.delete(d.ref));

  const deptsSnap = await getDocs(query(collection(db, "departments"), where("tenantId", "==", uid)));
  deptsSnap.docs.forEach((d) => batch.delete(d.ref));

  const reqsSnap = await getDocs(query(collection(db, "posterRequests"), where("tenantId", "==", uid)));
  reqsSnap.docs.forEach((d) => batch.delete(d.ref));

  await batch.commit();
}



// 18. Delete a doctor record
export async function deleteDoctor(id: string): Promise<void> {
  const docRef = doc(db, "doctors", id);
  await deleteDoc(docRef);
}

// 19. Delete a department record
export async function deleteDepartment(id: string): Promise<void> {
  const docRef = doc(db, "departments", id);
  await deleteDoc(docRef);
}

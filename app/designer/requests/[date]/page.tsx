"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import {
  Department,
  Doctor,
  ScheduleItem,
  PosterRequest,
  fetchActiveDepartments,
  fetchActiveDoctors,
  fetchPosterRequestWithItems,
  savePosterRequest,
  updatePosterRequestStatus,
  saveGeneratedPosterMetadata,
  fetchPosterSettings,
  savePosterSettings,
  saveDoctor,
  saveDepartment
} from "@/lib/services/db";
import { getEnglishDateString, getMalayalamDateString, getMalayalamMVMDateString } from "@/lib/utils/dateUtils";
import { parseSchedule } from "@/lib/utils/scheduleParser";
import { unicodeToMVM } from "@/lib/utils/malayalamMVMConverter";
import { generateServicePosterBlob } from "@/lib/services/servicePoster";
import AddDoctorModal from "@/components/AddDoctorModal";
import {
  Calendar,
  User,
  ArrowLeft,
  Save,
  CheckCircle,
  AlertCircle,
  Plus,
  ArrowUp,
  ArrowDown,
  Edit2,
  Trash2,
  Lock,
  Copy,
  Check,
  Building,
  Activity,
  Layers,
  ArrowRight,
  Eye,
  Download,
  RefreshCw,
  X,
  AlertTriangle,
  GripVertical,
  Image as ImageIcon
} from "lucide-react";

// Helper to format time (e.g. "09:00" -> "9:00 AM")
function formatTime12(time24: string): string {
  if (!time24) return "";
  const [hourStr, minStr] = time24.split(":");
  const hour = parseInt(hourStr, 10);
  const ampm = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${minStr} ${ampm}`;
}

function RequestDetailsContent() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const { date } = useParams();
  const dateString = date as string;

  // Master Data
  const [departments, setDepartments] = useState<Department[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);

  // Page States
  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>([]);
  const [status, setStatus] = useState<"draft" | "submitted" | "processing" | "completed">("submitted");
  const [createdBy, setCreatedBy] = useState("");
  const [createdByName, setCreatedByName] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showPhysiotherapy, setShowPhysiotherapy] = useState<boolean>(true);

  // Poster Generation States
  const [generating, setGenerating] = useState(false);
  const [generatedPoster, setGeneratedPoster] = useState<PosterRequest["generatedPoster"]>(undefined);
  const [posterVersions, setPosterVersions] = useState<NonNullable<PosterRequest["posterVersions"]>>([]);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewContainerWidth, setPreviewContainerWidth] = useState<number>(450);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const v2PreviewRef = useRef<HTMLDivElement | null>(null);
  const [v2PreviewHeight, setV2PreviewHeight] = useState<number>(1300);
  const [posterLayout, setPosterLayout] = useState<"v1" | "v2">("v2");

  useEffect(() => {
    if (!showPreviewModal) return;
    const updateWidth = () => {
      if (previewContainerRef.current) {
        const w = previewContainerRef.current.clientWidth;
        if (w > 0) {
          setPreviewContainerWidth(Math.min(w, 450));
        }
      }
    };
    updateWidth();
    const timer = setTimeout(updateWidth, 50);
    window.addEventListener("resize", updateWidth);

    let observer: ResizeObserver | null = null;
    if (v2PreviewRef.current && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const h = entry.contentRect.height;
          if (h > 0) {
            setV2PreviewHeight(h + 88); // include 44px top + 44px bottom padding
          }
        }
      });
      observer.observe(v2PreviewRef.current);
      if (v2PreviewRef.current.offsetHeight > 0) {
        setV2PreviewHeight(v2PreviewRef.current.offsetHeight);
      }
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", updateWidth);
      if (observer) observer.disconnect();
    };
  }, [showPreviewModal, posterLayout, scheduleItems, showPhysiotherapy]);
  const [validationErrors, setValidationErrors] = useState<{ type: string; id: string; name: string; field: string; path: string }[]>([]);
  const [showValidationModal, setShowValidationModal] = useState(false);

  // Copy Feedback State
  const [copiedFields, setCopiedFields] = useState<{ [key: string]: boolean }>({});

  // Date Positioning & Layout States
  const [datePositionX, setDatePositionX] = useState<number>(80);
  const [datePositionY, setDatePositionY] = useState<number>(80);
  const [isSavingPosition, setIsSavingPosition] = useState<boolean>(false);
  const [positionSavedFeedback, setPositionSavedFeedback] = useState<boolean>(false);

  // Auto-Regenerate on Download states
  const [isPosterOutdated, setIsPosterOutdated] = useState(false);
  const [isDownloadingPNG, setIsDownloadingPNG] = useState(false);
  const [lastGeneratedBlob, setLastGeneratedBlob] = useState<Blob | null>(null);

  const [yStr, mStr, dStr] = (dateString || "").split("-");
  const isSundayDate = Boolean(
    yStr && mStr && dStr && new Date(Number(yStr), Number(mStr) - 1, Number(dStr)).getDay() === 0
  );

  // Workflow Confirmation Modals
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);

  // Edit Schedule Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ScheduleItem | null>(null);

  // Add Master Doctor Modal State (for New Doctor Detected)
  const [isAddMasterDoctorModalOpen, setIsAddMasterDoctorModalOpen] = useState(false);
  const [masterDocTargetItem, setMasterDocTargetItem] = useState<any | null>(null);
  const [masterDocDepartmentId, setMasterDocDepartmentId] = useState("");
  const [masterDocName, setMasterDocName] = useState("");
  const [masterDocMVM, setMasterDocMVM] = useState("");
  const [masterDocQualification, setMasterDocQualification] = useState("");
  const [masterDocSaving, setMasterDocSaving] = useState(false);
  const [masterDocError, setMasterDocError] = useState<string | null>(null);
  const [dismissedNewDoctorBanner, setDismissedNewDoctorBanner] = useState(false);

  // Department Modal State (Fix missing MVM or Add department inline)
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [deptFormEngName, setDeptFormEngName] = useState("");
  const [deptFormMalUni, setDeptFormMalUni] = useState("");
  const [deptFormMalMVM, setDeptFormMalMVM] = useState("");
  const [deptSaving, setDeptSaving] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);

  // Bulk Import States
  const [pastedText, setPastedText] = useState("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);

  // Load request details and master data
  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const deptsData = await fetchActiveDepartments();
      const docsData = await fetchActiveDoctors();
      setDepartments(deptsData);
      setDoctors(docsData);

      // Load date position and layout settings (user-specific posterLayout takes precedence)
      try {
        const settings = await fetchPosterSettings();
        setDatePositionX(settings.datePositionX);
        setDatePositionY(settings.datePositionY);
        setPosterLayout(profile?.posterLayout || settings.posterLayout);
      } catch (settingsErr) {
        console.error("Failed to load poster settings", settingsErr);
      }

      const request = await fetchPosterRequestWithItems(dateString);
      if (request) {
        const loadedItems = (request.scheduleItems || []).map((item) => {
          if ((item.id === "fixed_physio" || item.departmentId === "dept_physiotherapy") && item.endTime === "17:00") {
            return { ...item, endTime: "18:00" };
          }
          return item;
        });
        setScheduleItems(loadedItems);
        setStatus(request.status);
        setCreatedBy(request.createdBy);
        setCreatedByName(request.createdByName || "Hospital Staff");
        setGeneratedPoster(request.generatedPoster);
        setPosterVersions(request.posterVersions || []);
        const dateObj = new Date(dateString);
        const isWeekday = dateObj.getDay() !== 0; // 0 is Sunday
        setShowPhysiotherapy(request.showPhysiotherapy !== undefined ? request.showPhysiotherapy : isWeekday);

        // Check if generated poster is outdated relative to database schedule edits
        const genTime = request.generatedPoster?.generatedAt?.toDate?.()?.getTime() || 0;
        const updTime = request.updatedAt?.toDate?.()?.getTime() || 0;
        const isOutdated = !request.generatedPoster || (updTime > 0 && genTime < updTime - 2000);
        setIsPosterOutdated(isOutdated);
      } else {
        // Initialize new schedule for dates with no prior request
        const dateObj = new Date(dateString);
        const isWeekday = dateObj.getDay() !== 0;
        setScheduleItems([]);
        setStatus("draft");
        setCreatedBy(user?.uid || "");
        setCreatedByName("Designer (New)");
        setShowPhysiotherapy(isWeekday);
      }
    } catch (err: any) {
      console.error(err);
      setError("Failed to load poster request details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (dateString) {
      loadData();
    }
  }, [dateString]);

  // Join master data names and MVM properties
  const joinedItems = scheduleItems.map((item) => {
    if (item.itemType === "fixed_service") {
      const dept = departments.find((d) => d.id === item.departmentId);
      return {
        ...item,
        departmentNameEnglish: dept ? dept.nameEnglish : (item.departmentNameEnglish || "Physiotherapy & Rehabilitation"),
        departmentNameMalayalamUnicode: dept ? dept.nameMalayalamUnicode : (item.departmentNameMalayalamUnicode || "ഫിസിയോതെറാപ്പി & റീഹാബിലിറ്റേഷൻ"),
        departmentNameMalayalamMVM: dept ? dept.nameMalayalamMVM : (item.departmentNameMalayalamMVM || "^nkntbmsXdm]n & dnlm_nentäj³"),
      };
    } else {
      // Find doctor by ID or by matching name/aliases
      const docObj = doctors.find((d) => {
        if (item.doctorId && d.id === item.doctorId) return true;
        const malName = (item.doctorNameMalayalamUnicode || "").trim().toLowerCase();
        const engName = (item.doctorNameEnglish || "").trim().toLowerCase();
        const dMalName = (d.nameMalayalamUnicode || "").trim().toLowerCase();
        const dEngName = (d.nameEnglish || "").trim().toLowerCase();

        const isGeneric = (name: string) => !name || name === "new doctor" || name === "unknown doctor";

        if (!isGeneric(malName) && (dMalName === malName || dEngName === malName || d.aliases?.some(a => a.trim().toLowerCase() === malName))) {
          return true;
        }
        if (!isGeneric(engName) && (dEngName === engName || dMalName === engName || d.aliases?.some(a => a.trim().toLowerCase() === engName))) {
          return true;
        }
        return false;
      });

      const resolvedDeptId = docObj ? docObj.departmentId : item.departmentId;
      const dept = departments.find((d) => d.id === resolvedDeptId);
      return {
        ...item,
        doctorId: docObj ? docObj.id : item.doctorId,
        departmentId: resolvedDeptId,
        doctorNameEnglish: docObj ? docObj.nameEnglish : (item.doctorNameEnglish || "Unknown Doctor"),
        doctorNameMalayalamUnicode: docObj ? docObj.nameMalayalamUnicode : (item.doctorNameMalayalamUnicode || ""),
        doctorNameMalayalamMVM: docObj ? docObj.nameMalayalamMVM : (item.doctorNameMalayalamMVM || ""),
        doctorQualificationEnglish: typeof item.doctorQualificationEnglish === "string" 
          ? item.doctorQualificationEnglish 
          : (docObj?.qualificationEnglish || ""),
        doctorQualificationMalayalamUnicode: typeof item.doctorQualificationMalayalamUnicode === "string"
          ? item.doctorQualificationMalayalamUnicode
          : (docObj?.qualificationMalayalamUnicode || ""),
        doctorQualificationMalayalamMVM: typeof item.doctorQualificationMalayalamMVM === "string"
          ? item.doctorQualificationMalayalamMVM
          : (docObj?.qualificationMalayalamMVM || ""),
        departmentNameEnglish: dept ? dept.nameEnglish : (item.departmentNameEnglish || "Unknown Department"),
        departmentNameMalayalamUnicode: dept ? dept.nameMalayalamUnicode : (item.departmentNameMalayalamUnicode || ""),
        departmentNameMalayalamMVM: dept ? dept.nameMalayalamMVM : (item.departmentNameMalayalamMVM || ""),
      };
    }
  });

  // Group items by department
  const groupedDeps: {
    departmentId: string;
    departmentNameMalayalamUnicode: string;
    departmentNameEnglish: string;
    departmentNameMalayalamMVM: string;
    isFixed: boolean;
    items: any[];
  }[] = [];

  joinedItems.forEach((item) => {
    const isFixed = item.itemType === "fixed_service";
    const existingGroup = groupedDeps.find(
      (g) => g.departmentId === item.departmentId && g.isFixed === isFixed
    );

    if (existingGroup) {
      existingGroup.items.push(item);
    } else {
      groupedDeps.push({
        departmentId: item.departmentId,
        departmentNameMalayalamUnicode: item.departmentNameMalayalamUnicode || item.departmentNameEnglish || "Unknown Department",
        departmentNameEnglish: item.departmentNameEnglish || "Unknown Department",
        departmentNameMalayalamMVM: item.departmentNameMalayalamMVM || "",
        isFixed,
        items: [item],
      });
    }
  });

  // Check for newly detected doctors not in master database
  const newDoctorItems = joinedItems.filter((item) => {
    if (item.itemType === "fixed_service") return false;
    return !item.doctorId || !doctors.some((d) => d.id === item.doctorId);
  });
  const hasNewDoctors = newDoctorItems.length > 0;
  const uniqueNewDoctorNames = Array.from(
    new Set(
      newDoctorItems.map((item) =>
        (item.doctorNameMalayalamUnicode || item.doctorNameEnglish || "New Doctor").trim()
      )
    )
  );

  // Check if any MVM data is missing in the current schedule list
  const hasMissingMVM = joinedItems.some((item) => {
    if (item.itemType === "fixed_service") {
      return !item.departmentNameMalayalamMVM;
    } else {
      const isEnglish = !/[\u0D00-\u0D7F]/.test(item.doctorNameMalayalamUnicode || "");
      if (isEnglish) {
        return !item.departmentNameMalayalamMVM;
      }
      return (
        !item.departmentNameMalayalamMVM ||
        !item.doctorNameMalayalamMVM
      );
    }
  });

  // Open Master Doctor Add Modal for detected new doctor
  const handleOpenAddMasterDoctor = (item: any) => {
    const docName = item.doctorNameMalayalamUnicode || item.doctorNameEnglish || "";
    setMasterDocTargetItem(item);
    setMasterDocDepartmentId(item.departmentId && departments.some(d => d.id === item.departmentId) ? item.departmentId : (departments[0]?.id || ""));
    setMasterDocName(docName);
    setMasterDocMVM(item.doctorNameMalayalamMVM || unicodeToMVM(docName));
    setMasterDocQualification(item.doctorQualificationEnglish || "");
    setMasterDocError(null);
    setIsAddMasterDoctorModalOpen(true);
  };

  // Open modal/action to fix missing MVM content
  const handleOpenFixMVM = () => {
    const errors: typeof validationErrors = [];
    const seenDepts = new Set<string>();
    const seenDocs = new Set<string>();
    const missingDocs: any[] = [];

    joinedItems.forEach((item) => {
      if (item.itemType === "fixed_service") {
        if (!item.departmentNameMalayalamMVM && !seenDepts.has(item.departmentId)) {
          seenDepts.add(item.departmentId);
          errors.push({
            type: "department",
            id: item.departmentId,
            name: item.departmentNameEnglish || "Fixed Service Department",
            field: "Department MVM Value",
            path: "/designer/doctors",
          });
        }
      } else {
        if (!item.departmentNameMalayalamMVM && item.departmentId && !seenDepts.has(item.departmentId)) {
          seenDepts.add(item.departmentId);
          errors.push({
            type: "department",
            id: item.departmentId,
            name: item.departmentNameEnglish || "Department",
            field: "Department MVM Value",
            path: "/designer/doctors",
          });
        }
        if (!item.doctorId || !doctors.some((d) => d.id === item.doctorId)) {
          const docKey = item.doctorNameMalayalamUnicode || item.doctorNameEnglish || item.id;
          if (!seenDocs.has(docKey)) {
            seenDocs.add(docKey);
            errors.push({
              type: "doctor",
              id: item.id,
              name: item.doctorNameMalayalamUnicode || item.doctorNameEnglish || "New Doctor",
              field: "New Doctor detected (Not in database)",
              path: "/designer/doctors",
            });
          }
        } else if (item.doctorId && !seenDocs.has(item.doctorId)) {
          const isEnglish = !/[\u0D00-\u0D7F]/.test(item.doctorNameMalayalamUnicode || "");
          if (!isEnglish && !item.doctorNameMalayalamMVM) {
            seenDocs.add(item.doctorId);
            missingDocs.push(item);
            errors.push({
              type: "doctor",
              id: item.doctorId,
              name: item.doctorNameEnglish || item.doctorNameMalayalamUnicode || "Doctor",
              field: "Doctor Name MVM",
              path: "/designer/doctors",
            });
          }
        }
      }
    });

    if (errors.length === 1 && missingDocs.length === 1) {
      handleOpenAddMasterDoctor(missingDocs[0]);
    } else {
      setValidationErrors(errors);
      setShowValidationModal(true);
    }
  };

  // Save new doctor into master database and link to current schedule
  const handleSaveMasterDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!masterDocDepartmentId) {
      setMasterDocError("Please select a department.");
      return;
    }
    if (!masterDocName.trim()) {
      setMasterDocError("Please enter doctor name.");
      return;
    }

    setMasterDocSaving(true);
    setMasterDocError(null);

    try {
      const docId = `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      const newDocRecord: Doctor = {
        id: docId,
        departmentId: masterDocDepartmentId,
        nameEnglish: masterDocName.trim(),
        nameMalayalamUnicode: masterDocName.trim(),
        nameMalayalamMVM: masterDocMVM.trim(),
        qualificationEnglish: masterDocQualification.trim(),
        qualificationMalayalamUnicode: masterDocQualification.trim(),
        qualificationMalayalamMVM: "",
        isActive: true,
        aliases: [masterDocName.trim()],
      };

      await saveDoctor(docId, newDocRecord);

      // 1. Immediately update active doctors state in React
      setDoctors((prev) => [...prev.filter((d) => d.id !== docId), newDocRecord]);

      // 2. Link matching schedule item(s) to the new doctor
      const targetId = masterDocTargetItem?.id;
      const targetName = (masterDocTargetItem?.doctorNameMalayalamUnicode || masterDocTargetItem?.doctorNameEnglish || "").trim().toLowerCase();

      const updatedSchedule = scheduleItems.map((si) => {
        const isTarget = Boolean(targetId && si.id === targetId);
        const siMalName = (si.doctorNameMalayalamUnicode || "").trim().toLowerCase();
        const siEngName = (si.doctorNameEnglish || "").trim().toLowerCase();
        const savedName = masterDocName.trim().toLowerCase();

        const isSameName = Boolean(
          !si.doctorId && targetName && targetName !== "new doctor" && targetName !== "unknown doctor" &&
          (siMalName === targetName || siEngName === targetName)
        );
        const isDocNameMatch = Boolean(
          !si.doctorId && savedName && (siMalName === savedName || siEngName === savedName)
        );

        if (isTarget || isSameName || isDocNameMatch) {
          return {
            ...si,
            doctorId: docId,
            departmentId: masterDocDepartmentId,
            doctorNameMalayalamUnicode: masterDocName.trim(),
            doctorNameEnglish: masterDocName.trim(),
            doctorNameMalayalamMVM: masterDocMVM.trim(),
            doctorQualificationEnglish: masterDocQualification.trim(),
          };
        }
        return si;
      });

      setScheduleItems(updatedSchedule);

      // 3. Auto-save schedule to Firestore so linking is persisted
      try {
        const payloadItems = updatedSchedule.map((item, index) => ({
          doctorId: item.doctorId,
          departmentId: item.departmentId,
          startTime: item.startTime,
          endTime: item.endTime,
          displayOrder: index,
          itemType: item.itemType,
          doctorNameMalayalamUnicode: item.doctorNameMalayalamUnicode || "",
          doctorQualificationEnglish: typeof item.doctorQualificationEnglish === "string" ? item.doctorQualificationEnglish : "",
          doctorNameEnglish: item.doctorNameEnglish || "",
        }));
        await savePosterRequest(dateString, createdBy || user?.uid || "", status, payloadItems, showPhysiotherapy);
      } catch (saveErr) {
        console.error("Auto-save schedule failed after adding doctor:", saveErr);
      }

      // Check if any other new doctors remain in schedule
      const remainingNewDocs = updatedSchedule.filter(
        item => item.itemType !== "fixed_service" && (!item.doctorId || (!doctors.some(d => d.id === item.doctorId) && item.doctorId !== docId))
      );
      if (remainingNewDocs.length === 0) {
        setDismissedNewDoctorBanner(true);
      }

      // Re-fetch doctors in background to ensure database cache sync
      fetchActiveDoctors().then((refreshedDocs) => {
        setDoctors(refreshedDocs);
      }).catch(console.error);

      setIsPosterOutdated(true);
      setIsAddMasterDoctorModalOpen(false);
      setToastMessage(`Doctor "${masterDocName.trim()}" added to database!`);
      setTimeout(() => setToastMessage(null), 3000);
    } catch (err: any) {
      console.error("Failed to add doctor to master database:", err);
      setMasterDocError(err?.message || "Failed to save doctor. Please try again.");
    } finally {
      setMasterDocSaving(false);
    }
  };

  // Open Fix or Add Department Modal
  const handleOpenFixDepartment = (deptIdOrName: string) => {
    const existing = departments.find(
      (d) => d.id === deptIdOrName || d.nameEnglish === deptIdOrName || d.nameMalayalamUnicode === deptIdOrName
    );
    if (existing) {
      setEditingDeptId(existing.id);
      setDeptFormEngName(existing.nameEnglish || "");
      setDeptFormMalUni(existing.nameMalayalamUnicode || "");
      const mvm = existing.nameMalayalamMVM || unicodeToMVM(existing.nameMalayalamUnicode || existing.nameEnglish);
      setDeptFormMalMVM(mvm);
    } else {
      setEditingDeptId(null);
      setDeptFormEngName(deptIdOrName || "");
      setDeptFormMalUni(deptIdOrName || "");
      setDeptFormMalMVM(unicodeToMVM(deptIdOrName || ""));
    }
    setDeptError(null);
    setIsDeptModalOpen(true);
  };

  // Save Department from Modal
  const handleSaveDeptModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const eng = deptFormEngName.trim() || deptFormMalUni.trim();
    const mal = deptFormMalUni.trim() || deptFormEngName.trim();
    const mvm = deptFormMalMVM.trim() || unicodeToMVM(mal);

    if (!eng && !mal) {
      setDeptError("Please provide a department name.");
      return;
    }
    if (!mvm) {
      setDeptError("Please provide the department MVM code for poster generation.");
      return;
    }

    setDeptSaving(true);
    setDeptError(null);
    try {
      const targetId = editingDeptId || `dept_${Date.now()}`;
      await saveDepartment(targetId, {
        nameEnglish: eng,
        nameMalayalamUnicode: mal,
        nameMalayalamMVM: mvm,
        isActive: true,
      });

      const refreshedDepts = await fetchActiveDepartments();
      setDepartments(refreshedDepts);

      // Sync schedule items in local state with updated department data
      setScheduleItems((prev) =>
        prev.map((it) =>
          it.departmentId === targetId
            ? {
                ...it,
                departmentNameEnglish: eng,
                departmentNameMalayalamUnicode: mal,
                departmentNameMalayalamMVM: mvm,
              }
            : it
        )
      );

      if (isAddMasterDoctorModalOpen) {
        setMasterDocDepartmentId(targetId);
      }

      setValidationErrors((prev) =>
        prev.filter((err) => err.id !== targetId && err.name !== eng && err.name !== mal)
      );

      setIsDeptModalOpen(false);
      setIsPosterOutdated(true);
      setToastMessage(`Department "${eng || mal}" saved successfully!`);
      setTimeout(() => setToastMessage(null), 3000);
    } catch (err: any) {
      console.error(err);
      setDeptError(err?.message || "Failed to save department.");
    } finally {
      setDeptSaving(false);
    }
  };

  // Handle Add Doctor (Designer Schedule Override)
  const handleAddDoctor = (newItemPayload: Omit<ScheduleItem, "id" | "createdAt" | "updatedAt">) => {
    const newItem: ScheduleItem = {
      ...newItemPayload,
      id: `local_${Date.now()}`,
      displayOrder: scheduleItems.length,
    };

    // Put doctor items before the fixed service if it exists
    const fixedIndex = scheduleItems.findIndex((item) => item.itemType === "fixed_service");
    if (fixedIndex !== -1) {
      const updated = [...scheduleItems];
      updated.splice(fixedIndex, 0, newItem);
      updated.forEach((item, idx) => { item.displayOrder = idx; });
      setScheduleItems(updated);
    } else {
      setScheduleItems([...scheduleItems, newItem]);
    }
    setIsPosterOutdated(true);
  };

  // Handle Edit Doctor (Designer Override)
  const handleEditDoctor = (id: string, updatedItemPayload: Omit<ScheduleItem, "id" | "createdAt" | "updatedAt">) => {
    setScheduleItems(
      scheduleItems.map((item) =>
        item.id === id ? { ...item, ...updatedItemPayload } : item
      )
    );
    setEditingItem(null);
    setIsPosterOutdated(true);
  };

  // Handle Delete Doctor
  const handleDeleteDoctor = (id: string) => {
    const updated = scheduleItems.filter((item) => item.id !== id);
    updated.forEach((item, idx) => { item.displayOrder = idx; });
    setScheduleItems(updated);
    setIsPosterOutdated(true);
  };

  // Helper to convert parsed items into ScheduleItems format
  const convertParsedToScheduleItems = (parsedItems: any[]): ScheduleItem[] => {
    return parsedItems.map((item, index) => {
      if (item.isUnknownDoctor || !item.doctor) {
        return {
          id: `parsed_${Date.now()}_${index}_${Math.random().toString(36).substr(2, 5)}`,
          doctorId: null,
          departmentId: item.department ? item.department.id : (item.departmentId || "unknown_dept"),
          startTime: item.startTime || "09:00",
          endTime: item.endTime || "13:00",
          itemType: "doctor" as const,
          doctorNameMalayalamUnicode: item.doctorNameUnicode || "New Doctor",
          doctorNameMalayalamMVM: unicodeToMVM(item.doctorNameUnicode || ""),
          doctorQualificationEnglish: item.qualification || "",
          displayOrder: index
        };
      } else {
        return {
          id: `parsed_${Date.now()}_${index}_${Math.random().toString(36).substr(2, 5)}`,
          doctorId: item.doctor.id,
          departmentId: item.department ? item.department.id : (item.departmentId || "unknown_dept"),
          startTime: item.startTime || "09:00",
          endTime: item.endTime || "13:00",
          itemType: "doctor" as const,
          displayOrder: index
        };
      }
    });
  };

  // Bulk Import Handlers
  const handleParseSchedule = async () => {
    if (!pastedText.trim()) {
      setError("Please paste some schedule text first.");
      return;
    }

    setError(null);
    try {
      const parsed = parseSchedule(pastedText, departments, doctors);
      const parsedItemsToLoad = convertParsedToScheduleItems(parsed.items);

      // Auto-inject Physiotherapy service if weekday
      const dateObj = new Date(dateString);
      const isWeekday = dateObj.getDay() !== 0; // 0 is Sunday
      if (isWeekday && showPhysiotherapy) {
        parsedItemsToLoad.push({
          id: "fixed_physio",
          doctorId: null,
          departmentId: "dept_physiotherapy",
          startTime: "09:00",
          endTime: "18:00",
          displayOrder: parsedItemsToLoad.length,
          itemType: "fixed_service",
        });
      }

      setScheduleItems(parsedItemsToLoad);
      setPastedText("");
      setIsPosterOutdated(true);
      setToastMessage("Schedule imported");
      setTimeout(() => setToastMessage(null), 3000);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to parse schedule. Please try again.");
    }
  };

  // Handle Clear All Items
  const handleClearAllItems = () => {
    if (window.confirm("Are you sure you want to clear all items in the schedule? This will empty the list.")) {
      setScheduleItems([]);
      setIsPosterOutdated(true);
    }
  };

  // Reordering groups via Drag & Drop
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIdx(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === index) return;

    const draggable = groupedDeps.filter(g => !g.isFixed);
    const fixed = groupedDeps.filter(g => g.isFixed);

    if (draggedIdx >= draggable.length || index >= draggable.length) return;

    const draggedGroup = draggable[draggedIdx];
    draggable.splice(draggedIdx, 1);
    draggable.splice(index, 0, draggedGroup);

    // Reconstruct flat scheduleItems
    const newScheduleItems: ScheduleItem[] = [];
    [...draggable, ...fixed].forEach((g) => {
      g.items.forEach((item) => {
        const orig = scheduleItems.find(si => si.id === item.id);
        if (orig) {
          newScheduleItems.push(orig);
        }
      });
    });

    newScheduleItems.forEach((item, idx) => {
      item.displayOrder = idx;
    });

    setScheduleItems(newScheduleItems);
    setIsPosterOutdated(true);
    setDraggedIdx(null);
  };

  const handleDragEnd = () => {
    setDraggedIdx(null);
  };

  // Reordering doctors within the same department card
  const moveDoctorWithinDept = (groupIndex: number, doctorIndex: number, direction: "up" | "down") => {
    const groups = [...groupedDeps];
    const group = groups[groupIndex];
    const targetIndex = direction === "up" ? doctorIndex - 1 : doctorIndex + 1;

    if (targetIndex >= 0 && targetIndex < group.items.length) {
      const temp = group.items[doctorIndex];
      group.items[doctorIndex] = group.items[targetIndex];
      group.items[targetIndex] = temp;

      // Reconstruct flat scheduleItems
      const newScheduleItems: ScheduleItem[] = [];
      groups.forEach((g) => {
        g.items.forEach((item) => {
          const orig = scheduleItems.find(si => si.id === item.id);
          if (orig) {
            newScheduleItems.push(orig);
          }
        });
      });

      newScheduleItems.forEach((item, idx) => {
        item.displayOrder = idx;
      });

      setScheduleItems(newScheduleItems);
      setIsPosterOutdated(true);
    }
  };

  // Copy Clipboard action wrapper
  const copyToClipboard = (text: string, fieldKey: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedFields({ ...copiedFields, [fieldKey]: true });
    setTimeout(() => {
      setCopiedFields((prev) => ({ ...prev, [fieldKey]: false }));
    }, 1500);
  };

  // Copy Single Doctor Block in logical lines
  const copyDoctorBlock = (item: any, mode: "unicode" | "mvm", key: string) => {
    const isFixed = item.itemType === "fixed_service";
    let blockText = "";

    if (mode === "unicode") {
      blockText = isFixed
        ? `${item.departmentNameMalayalamUnicode}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`
        : `${item.departmentNameMalayalamUnicode}\n${item.doctorNameMalayalamUnicode}\n${item.doctorQualificationMalayalamUnicode}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
    } else {
      blockText = isFixed
        ? `${item.departmentNameMalayalamMVM || "[MVM Dept Missing]"}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`
        : `${item.departmentNameMalayalamMVM || "[MVM Dept Missing]"}\n${item.doctorNameMalayalamMVM || "[MVM Name Missing]"}\n${item.doctorQualificationEnglish || ""}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
    }

    copyToClipboard(blockText, key);
  };

  // Copy All Poster Content (All Doctors in displayOrder sequence)
  const copyAllPosterContent = (mode: "unicode" | "mvm", key: string) => {
    const blocks = groupedDeps.map((group) => {
      if (group.isFixed) {
        const item = group.items[0];
        if (mode === "unicode") {
          return `${group.departmentNameMalayalamUnicode}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
        } else {
          return `${group.departmentNameMalayalamMVM || "MVM content missing"}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
        }
      } else {
        const deptHeader = mode === "unicode"
          ? group.departmentNameMalayalamUnicode
          : (group.departmentNameMalayalamMVM || "MVM content missing");

        const docsText = group.items.map((item) => {
          if (mode === "unicode") {
            const qual = item.doctorQualificationMalayalamUnicode || item.doctorQualificationEnglish || "";
            return `${item.doctorNameMalayalamUnicode || item.doctorNameEnglish}\n${qual}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
          } else {
            return `${item.doctorNameMalayalamMVM || "MVM content missing"}\n${item.doctorQualificationEnglish || ""}\n${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
          }
        }).join("\n");

        return `${deptHeader}\n${docsText}`;
      }
    });

    copyToClipboard(blocks.join("\n\n"), key);
  };

  // Update request status helper
  const handleUpdateStatus = async (newStatus: "draft" | "submitted" | "processing" | "completed") => {
    setSaving(true);
    setError(null);
    try {
      await updatePosterRequestStatus(dateString, newStatus);
      setStatus(newStatus);
      setShowReopenConfirm(false);
    } catch (err: any) {
      console.error(err);
      setError("Failed to update status in database.");
    } finally {
      setSaving(false);
    }
  };

  // Save changes to schedule overrides
  const handleSaveScheduleOverrides = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);

    try {
      const payloadItems = scheduleItems.map((item, index) => ({
        doctorId: item.doctorId,
        departmentId: item.departmentId,
        startTime: item.startTime,
        endTime: item.endTime,
        displayOrder: index,
        itemType: item.itemType,
        doctorNameMalayalamUnicode: item.doctorNameMalayalamUnicode || "",
        doctorQualificationEnglish: typeof item.doctorQualificationEnglish === "string" ? item.doctorQualificationEnglish : "",
        doctorNameEnglish: item.doctorNameEnglish || "",
      }));

      await savePosterRequest(dateString, createdBy || user.uid, status, payloadItems, showPhysiotherapy);
      setShowSuccess(true);
    } catch (err: any) {
      console.error(err);
      setError("Failed to save schedule changes.");
    } finally {
      setSaving(false);
    }
  };

  // Generate poster PNG via server-side Puppeteer and upload to Storage
  const handleGeneratePoster = async () => {
    // 1. Run validation checks
    const errors: typeof validationErrors = [];
    const seenDepts = new Set<string>();
    const seenDocs = new Set<string>();

    joinedItems.forEach((item) => {
      if (item.itemType === "fixed_service") {
        if (!item.departmentNameMalayalamMVM && !seenDepts.has(item.departmentId)) {
          seenDepts.add(item.departmentId);
          errors.push({
            type: "department",
            id: item.departmentId,
            name: item.departmentNameEnglish || "Fixed Service Department",
            field: "Department MVM Value",
            path: "/designer/doctors",
          });
        }
      } else {
        if (!item.departmentNameMalayalamMVM && item.departmentId && !seenDepts.has(item.departmentId)) {
          seenDepts.add(item.departmentId);
          errors.push({
            type: "department",
            id: item.departmentId,
            name: item.departmentNameEnglish || "Department",
            field: "Department MVM Value",
            path: "/designer/doctors",
          });
        }
        if (!item.doctorId || !doctors.some(d => d.id === item.doctorId)) {
          const docKey = item.doctorNameMalayalamUnicode || item.doctorNameEnglish || item.id;
          if (!seenDocs.has(docKey)) {
            seenDocs.add(docKey);
            errors.push({
              type: "doctor",
              id: item.id,
              name: item.doctorNameMalayalamUnicode || item.doctorNameEnglish || "New Doctor",
              field: "New Doctor detected (Not in database)",
              path: "/designer/doctors",
            });
          }
        } else if (item.doctorId && !seenDocs.has(item.doctorId)) {
          const isEnglish = !/[\u0D00-\u0D7F]/.test(item.doctorNameMalayalamUnicode || "");
          if (!isEnglish && !item.doctorNameMalayalamMVM) {
            seenDocs.add(item.doctorId);
            errors.push({
              type: "doctor",
              id: item.doctorId,
              name: item.doctorNameEnglish || "Doctor",
              field: "Name MVM",
              path: "/designer/doctors",
            });
          }
        }
      }
    });

    if (errors.length > 0) {
      setValidationErrors(errors);
      setShowValidationModal(true);
      return;
    }

    if (!user) return;
    setGenerating(true);
    setError(null);

    try {
      // 2. Call backend server-side Puppeteer rendering
      const response = await fetch("/api/designer/poster/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateString,
          showPhysiotherapy,
          datePositionX,
          datePositionY,
          posterLayout,
          items: joinedItems.map((i) => ({
            id: i.id,
            doctorId: i.doctorId,
            departmentId: i.departmentId,
            startTime: i.startTime,
            endTime: i.endTime,
            displayOrder: i.displayOrder,
            itemType: i.itemType,
            doctorNameEnglish: i.doctorNameEnglish,
            doctorNameMalayalamUnicode: i.doctorNameMalayalamUnicode,
            departmentNameEnglish: i.departmentNameEnglish,
            departmentNameMalayalamMVM: i.departmentNameMalayalamMVM,
            doctorNameMalayalamMVM: i.doctorNameMalayalamMVM,
            doctorQualificationEnglish: i.doctorQualificationEnglish,
          })),
        }),
      });

      if (!response.ok) {
        const errJson = await response.json();
        throw new Error(errJson.error || "Failed to render poster image");
      }

      const imageBlob = await response.blob();
      setLastGeneratedBlob(imageBlob);
      setIsPosterOutdated(false);

      // Auto-update request status from 'submitted' to 'processing'
      if (status === "submitted") {
        await updatePosterRequestStatus(dateString, "processing");
        setStatus("processing");
      }

      setPreviewZoom(1);
      return { imageBlob };
    } catch (err: any) {
      console.error(err);
      setError(`Failed to generate poster: ${err.message || err}`);
      return null;
    } finally {
      setGenerating(false);
    }
  };

  const handleSavePosition = async () => {
    setIsSavingPosition(true);
    try {
      await savePosterSettings({ datePositionX, datePositionY });
      setPositionSavedFeedback(true);
      setTimeout(() => setPositionSavedFeedback(false), 2050);
    } catch (err: any) {
      console.error(err);
      alert("Failed to save poster position settings: " + (err.message || err));
    } finally {
      setIsSavingPosition(false);
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  };

  const handleDownloadPNG = async () => {
    setIsDownloadingPNG(true);
    try {
      const [y, m, d] = (dateString || "").split("-").map(Number);
      const isSunday = new Date(y, m - 1, d).getDay() === 0;

      // 1. Fire database position and schedule saves in parallel with poster generation
      const payloadItems = scheduleItems.map((item, index) => ({
        doctorId: item.doctorId,
        departmentId: item.departmentId,
        startTime: item.startTime,
        endTime: item.endTime,
        displayOrder: index,
        itemType: item.itemType,
      }));

      const syncPositionPromise = savePosterSettings({ datePositionX, datePositionY }).catch((e) =>
        console.error("Async position save error:", e)
      );
      const syncRequestPromise = savePosterRequest(
        dateString,
        createdBy || user?.uid || "",
        status,
        payloadItems,
        showPhysiotherapy
      ).catch((e) => console.error("Async request save error:", e));

      // 2. Schedule Poster: Use cached blob if valid; otherwise generate
      const schedulePosterPromise = (async () => {
        if (lastGeneratedBlob && !isPosterOutdated) {
          return lastGeneratedBlob;
        }
        const result = await handleGeneratePoster();
        return result?.imageBlob || null;
      })();

      // 3. Service Poster: Generate on client canvas (weekday only, skip on Sunday)
      const servicePosterPromise = !isSunday
        ? generateServicePosterBlob(dateString).catch((e) => {
            console.error("Service poster generation error:", e);
            return null;
          })
        : Promise.resolve(null);

      // Execute poster generation and database saves concurrently
      const [scheduleBlob, serviceBlob] = await Promise.all([
        schedulePosterPromise,
        servicePosterPromise,
        syncPositionPromise,
        syncRequestPromise,
      ]);

      // Trigger Schedule poster download
      if (scheduleBlob) {
        const scheduleFilename = `arogya-doctors-${dateString}.png`;
        triggerDownload(scheduleBlob, scheduleFilename);
      }

      // Trigger Services poster download (if weekday)
      if (serviceBlob) {
        const serviceFilename = `arogya-services-${dateString}.png`;
        setTimeout(() => {
          triggerDownload(serviceBlob, serviceFilename);
        }, 300);
      }
    } catch (err) {
      console.error("Poster download failed:", err);
      alert("Failed to download poster: " + err);
    } finally {
      setIsDownloadingPNG(false);
    }
  };

  // Get date in MVM format for preview overlay
  const mvmDate = getMalayalamMVMDateString(dateString);
  let calDayMonth = "";
  let calYearWeekday = "";
  if (mvmDate) {
    const parts = mvmDate.split(" ");
    if (parts.length >= 4) {
      calDayMonth = `${parts[0]} ${parts[1]}`;
      calYearWeekday = `${parts[2]} ${parts[3]}`;
    } else {
      calDayMonth = mvmDate;
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Back Link */}
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push("/designer/requests")}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-500 cursor-pointer transition-colors"
          >
            <ArrowLeft className="h-4.5 w-4.5" />
          </button>
          <span className="text-xs font-semibold text-slate-400">Back</span>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-100 rounded-2xl py-24 flex flex-col items-center justify-center gap-2">
          <div className="h-6 w-6 border-2 border-teal-600 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-xs text-slate-400 font-semibold mt-1">Loading workspace...</span>
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-100 text-xs font-semibold text-red-650 flex items-start gap-2">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Missing MVM / New Doctor Alert Banner */}
          {hasNewDoctors && !dismissedNewDoctorBanner ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-fadeIn">
              <div className="flex items-center gap-2.5">
                <AlertTriangleIcon className="h-5 w-5 shrink-0 text-amber-600" />
                <span className="font-bold text-sm text-amber-950">
                  New doctor name detected ({uniqueNewDoctorNames.length})
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => handleOpenAddMasterDoctor(newDoctorItems[0])}
                  className="bg-[#d97706] hover:bg-[#b45309] text-white font-bold text-xs px-4 py-2 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedNewDoctorBanner(true)}
                  className="p-1.5 rounded-lg hover:bg-amber-200/60 text-amber-700 hover:text-amber-900 transition-colors cursor-pointer"
                  title="Dismiss"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : hasMissingMVM ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-fadeIn">
              <div className="flex items-center gap-2.5">
                <AlertTriangleIcon className="h-5 w-5 shrink-0 text-amber-600" />
                <span className="font-bold text-sm text-amber-950">
                  Some MVM content is missing!
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={handleOpenFixMVM}
                  className="bg-[#d97706] hover:bg-[#b45309] text-white font-bold text-xs px-4 py-2 rounded-xl transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <span>Fix It</span>
                </button>
              </div>
            </div>
          ) : null}


          {/* Date Header Title & Date Selection */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
            <h2 className="text-xl font-bold text-slate-900">
              {getEnglishDateString(dateString)}
            </h2>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-400">Select Date:</span>
              <div className="relative flex items-center">
                <Calendar className="absolute left-3 h-4 w-4 text-teal-600 pointer-events-none" />
                <input
                  type="date"
                  value={dateString}
                  onChange={(e) => {
                    if (e.target.value && e.target.value !== dateString) {
                      router.push(`/designer/requests/${e.target.value}`);
                    }
                  }}
                  className="pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 cursor-pointer shadow-xs h-9"
                />
              </div>
            </div>
          </div>

          {/* Two Column Layout Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

            {/* LEFT COLUMN: Doctor List and Copy Area (Col span 8) */}
            <div className="lg:col-span-8 flex flex-col gap-5">

              {/* WhatsApp Paste Import Section */}
              <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-xs flex flex-col gap-3.5 animate-fadeIn">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-bold text-slate-800">Import Schedule</h3>
                </div>

                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="23/08/2026 ഞായർ&#10;&#10;ജനറൽ ഒ.പി&#10;ഡോ. മേബിൾ ജോൺ&#10;MBBS&#10;രാവിലെ 8 മണി രാത്രി 8 വരെ..."
                  rows={5}
                  className="w-full p-3.5 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 text-slate-700 bg-slate-50/10 resize-y min-h-[120px]"
                />

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const text = await navigator.clipboard.readText();
                        setPastedText(text);
                      } catch (err) {
                        alert("Clipboard permission not granted. Please paste text manually using keyboard shortcuts.");
                      }
                    }}
                    className="flex-1 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs rounded-xl py-3 transition-all flex items-center justify-center gap-1.5 cursor-pointer h-11 shadow-xs"
                  >
                    <span>Paste Text</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleParseSchedule}
                    className="flex-1 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl py-3 transition-all flex items-center justify-center gap-1.5 cursor-pointer h-11 shadow-xs"
                  >
                    <span>Import Schedule</span>
                  </button>
                </div>
              </div>

              {/* Doctors & Services List */}
              <div className="flex flex-col gap-4">
                <div className="flex justify-between items-center px-1">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">
                    Poster Items ({joinedItems.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    {joinedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllItems}
                        className="bg-red-50 hover:bg-red-100 border border-red-100 text-red-750 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Clear All</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItem(null);
                        setIsAddModalOpen(true);
                      }}
                      className="bg-white border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer hover:bg-slate-50 transition-colors shadow-xs"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add Doctor</span>
                    </button>
                  </div>
                </div>

                {joinedItems.length === 0 ? (
                  <div className="bg-white border border-slate-100 rounded-2xl py-12 px-6 flex flex-col items-center justify-center text-center gap-3">
                    <div className="p-3.5 rounded-full bg-teal-50/30 text-teal-600">
                      <Activity className="h-6 w-6" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <h4 className="font-bold text-slate-800 text-sm">Schedule is Empty</h4>
                      <p className="text-xs text-slate-400 max-w-[240px] leading-relaxed">
                        No items scheduled for this date.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {/* 1. Draggable groups loop */}
                    {groupedDeps
                      .filter((g) => !g.isFixed)
                      .map((group, groupIdx) => {
                        return (
                          <div
                            key={group.departmentId + "_doc"}
                            draggable
                            onDragStart={(e) => handleDragStart(e, groupIdx)}
                            onDragOver={(e) => handleDragOver(e, groupIdx)}
                            onDragEnd={handleDragEnd}
                            onDrop={(e) => handleDrop(e, groupIdx)}
                            className={`w-full bg-white border border-slate-100 rounded-2xl overflow-hidden shadow-xs transition-all duration-200 cursor-grab active:cursor-grabbing hover:shadow-md flex flex-col gap-1.5 ${draggedIdx === groupIdx ? "opacity-40 border-dashed border-teal-300" : ""
                              }`}
                          >
                            {group.items.map((item, docIdx) => {
                              const blockMvmKey = `mvm-${item.id}`;
                              const isNewDoctor = !item.doctorId || !doctors.some((d) => d.id === item.doctorId);
                              const isMalayalam = /[\u0D00-\u0D7F]/.test(item.doctorNameMalayalamUnicode || "");
                              const isMvmMissing = isMalayalam && !item.doctorNameMalayalamMVM;
                              const isDeptMvmMissing = !item.departmentNameMalayalamMVM;

                              return (
                                <div key={item.id} className="flex flex-col bg-white overflow-hidden">
                                  {/* Teal Banner */}
                                  <div className="bg-[#029688] p-4 flex justify-between items-start text-white gap-4">
                                    <div className="flex flex-col gap-1 min-w-0">
                                      {/* Department Name Badge - ONLY for the first doctor in the department */}
                                      {docIdx === 0 && (
                                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                          <span className="inline-block bg-white text-[#029688] text-[9.5px] font-bold px-2.5 py-0.5 rounded-full">
                                            {group.departmentNameMalayalamUnicode || group.departmentNameEnglish}
                                          </span>

                                          {/* Department MVM Warning / Fix Button */}
                                          {isDeptMvmMissing && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleOpenFixDepartment(group.departmentId);
                                              }}
                                              className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-amber-400 hover:bg-amber-300 text-amber-950 flex items-center gap-1 shrink-0 transition-colors cursor-pointer shadow-2xs"
                                              title="Click to add missing Department MVM"
                                            >
                                              <span className="h-1 w-1 rounded-full bg-amber-900 animate-pulse"></span>
                                              Dept MVM missing (Fix Now)
                                            </button>
                                          )}
                                        </div>
                                      )}

                                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                        {/* Doctor Name */}
                                        <h4 className="font-bold text-sm leading-tight truncate">
                                          {item.doctorNameMalayalamUnicode || item.doctorNameEnglish}
                                        </h4>

                                        {/* Doctor MVM Warning / New Doctor Badge */}
                                        {isNewDoctor ? (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenAddMasterDoctor(item);
                                            }}
                                            className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-amber-300 hover:bg-amber-400 text-amber-950 flex items-center gap-1 shrink-0 transition-colors cursor-pointer shadow-2xs"
                                            title="Click to add doctor to master database"
                                          >
                                            <span className="h-1.5 w-1.5 rounded-full bg-amber-900 animate-pulse"></span>
                                            <span>New Doctor (Add Now)</span>
                                          </button>
                                        ) : isMvmMissing ? (
                                          <span className="px-1.5 py-0.5 text-[8.5px] font-bold rounded-full bg-amber-400 text-amber-950 flex items-center gap-1 shrink-0">
                                            <span className="h-1.5 w-1.5 rounded-full bg-amber-900 animate-pulse"></span>
                                            Dr. MVM missing
                                          </span>
                                        ) : null}
                                      </div>

                                      {/* Doctor Qualification */}
                                      {item.doctorQualificationEnglish && (
                                        <span className="text-[#b2dfdb] text-xs font-semibold">
                                          {item.doctorQualificationEnglish}
                                        </span>
                                      )}
                                    </div>

                                    {/* Actions */}
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {/* Copy MVM button (only icon) */}
                                      <button
                                        type="button"
                                        onClick={() => copyDoctorBlock(item, "mvm", blockMvmKey)}
                                        className={`p-2 rounded-xl transition-all cursor-pointer flex items-center justify-center h-8 w-8 border-none shadow-sm ${copiedFields[blockMvmKey]
                                          ? "bg-[#e0f2f1] text-[#004d40]"
                                          : "bg-white text-teal-600 hover:bg-[#e0f2f1]"
                                          }`}
                                        title={copiedFields[blockMvmKey] ? "MVM Copied!" : "Copy MVM"}
                                      >
                                        {copiedFields[blockMvmKey] ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingItem(item);
                                          setIsAddModalOpen(true);
                                        }}
                                        className="p-2 rounded-xl bg-white text-teal-600 hover:bg-[#e0f2f1] transition-all cursor-pointer h-8 w-8 flex items-center justify-center border-none shadow-sm"
                                        title="Edit Doctor"
                                      >
                                        <Edit2 className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteDoctor(item.id)}
                                        className="p-2 rounded-xl bg-white text-red-500 hover:bg-red-50 transition-all cursor-pointer h-8 w-8 flex items-center justify-center border-none shadow-sm"
                                        title="Delete Doctor"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>

                                  {/* White Bottom Timing Block */}
                                  <div className="p-3 bg-white flex items-center justify-between text-xs border-t border-slate-50">
                                    <div className="text-[#029688] font-bold">
                                      {formatTime12(item.startTime)} - {formatTime12(item.endTime)}
                                    </div>

                                    {docIdx === group.items.length - 1 && (
                                      <div className="text-[#999999] flex items-center gap-1">
                                        <GripVertical className="h-4 w-4 cursor-grab" />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}

                    {/* 2. Static Fixed groups loop (Physiotherapy) */}
                    {groupedDeps
                      .filter((g) => g.isFixed)
                      .map((group) => {
                        if (!showPhysiotherapy) return null;

                        return (
                          <div
                            key={group.departmentId + "_fixed"}
                            className="w-full bg-white border border-slate-100 rounded-2xl overflow-hidden shadow-xs flex flex-col gap-1.5 cursor-default"
                          >
                            {group.items.map((item, docIdx) => {
                              const blockMvmKey = `mvm-${item.id}`;
                              const isDeptMvmMissing = !item.departmentNameMalayalamMVM;

                              return (
                                <div key={item.id} className="flex flex-col bg-white overflow-hidden">
                                  {/* Teal Banner */}
                                  <div className="bg-[#029688] p-4 flex justify-between items-start text-white gap-4">
                                    <div className="flex flex-col gap-1 min-w-0">
                                      {/* Department Name Badge */}
                                      {docIdx === 0 && (
                                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                          <span className="inline-block bg-white text-[#029688] text-[9.5px] font-bold px-2.5 py-0.5 rounded-full">
                                            {group.departmentNameMalayalamUnicode || group.departmentNameEnglish}
                                          </span>

                                          {/* Department MVM Warning / Fix Button */}
                                          {isDeptMvmMissing && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleOpenFixDepartment(group.departmentId);
                                              }}
                                              className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-amber-400 hover:bg-amber-300 text-amber-950 flex items-center gap-1 shrink-0 transition-colors cursor-pointer shadow-2xs"
                                              title="Click to add missing Department MVM"
                                            >
                                              <span className="h-1 w-1 rounded-full bg-amber-900 animate-pulse"></span>
                                              Dept MVM missing (Fix Now)
                                            </button>
                                          )}
                                        </div>
                                      )}

                                      {/* Service Name */}
                                      <h4 className="font-bold text-sm leading-tight mt-1 truncate">
                                        Physiotherapy & Rehabilitation Outpatient
                                      </h4>
                                    </div>

                                    {/* Copy MVM for Physiotherapy */}
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => copyDoctorBlock(item, "mvm", blockMvmKey)}
                                        className={`p-2 rounded-xl transition-all cursor-pointer flex items-center justify-center h-8 w-8 border-none shadow-sm ${copiedFields[blockMvmKey]
                                          ? "bg-[#e0f2f1] text-[#004d40]"
                                          : "bg-white text-teal-600 hover:bg-[#e0f2f1]"
                                          }`}
                                        title={copiedFields[blockMvmKey] ? "MVM Copied!" : "Copy MVM"}
                                      >
                                        {copiedFields[blockMvmKey] ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                      </button>
                                    </div>
                                  </div>

                                  {/* White Bottom Timing Block */}
                                  <div className="p-3 bg-white flex items-center justify-between text-xs border-t border-slate-50">
                                    <div className="text-[#029688] font-bold">
                                      {formatTime12(item.startTime)} - {formatTime12(item.endTime)}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Actions, Statuses, Date Copy (Col span 4) */}
            <div className="lg:col-span-4 flex flex-col gap-5">



              {/* Card 1.5: Poster Generation Settings */}
              <div className="bg-white border border-slate-100 p-5 rounded-2xl flex flex-col gap-4 shadow-xs">


                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-slate-800">Physiotherapy & Rehab</span>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Show or hide this fixed service block on the final generated poster.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox"
                      checked={showPhysiotherapy}
                      onChange={(e) => {
                        setShowPhysiotherapy(e.target.checked);
                        setIsPosterOutdated(true);
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                  </label>
                </div>
              </div>

              {/* Card 2: Poster Generation & Preview Card */}
              <div className="bg-white border border-slate-100 p-5 rounded-2xl flex flex-col gap-4 shadow-xs">

                {generating ? (
                  <div className="border border-slate-100 rounded-xl p-8 flex flex-col items-center justify-center gap-2 bg-slate-50/50">
                    <div className="h-6 w-6 border-2 border-teal-600 border-t-transparent rounded-full animate-spin"></div>
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-1">Generating PNG...</span>
                  </div>
                ) : scheduleItems.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewZoom(1);
                        setShowPreviewModal(true);
                      }}
                      className="w-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold text-xs py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 h-10 shadow-xs"
                    >
                      <Eye className="h-4 w-4 text-slate-400" />
                      <span>Preview Poster</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDownloadingPNG || generating}
                      onClick={handleDownloadPNG}
                      className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 h-10 disabled:bg-teal-400 shadow-xs"
                    >
                      {isDownloadingPNG ? (
                        <>
                          <div className="h-3 w-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Downloading...</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-4 w-4" />
                          <span>{isSundayDate ? "Download Poster" : "Download Both Posters"}</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="border border-dashed border-slate-200 rounded-xl p-6 flex flex-col items-center justify-center text-center gap-3">
                      <ImageIcon className="h-8 w-8 text-slate-350" />
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-bold text-slate-800 font-semibold">No poster generated yet</span>
                        <p className="text-[9px] text-slate-400 leading-relaxed max-w-[200px]">
                          Verify that all MVM values exist and generate the daily poster.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleGeneratePoster}
                        className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs py-2.5 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Generate Poster</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Version history and regenerate button removed for simplicity */}
              </div>

              {/* Card 3: Global Copy Schedule Action */}
              <div className="bg-white border border-slate-100 p-5 rounded-2xl flex flex-col gap-3 shadow-xs">


                <button
                  type="button"
                  onClick={() => copyAllPosterContent("unicode", "schedule-unicode")}
                  className={`w-full py-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${copiedFields["schedule-unicode"]
                    ? "bg-teal-50 border-teal-100 text-teal-700"
                    : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
                    }`}
                >
                  {copiedFields["schedule-unicode"] ? (
                    <><Check className="h-4 w-4 text-teal-600" /><span>Schedule Copied!</span></>
                  ) : (
                    <><Copy className="h-4 w-4 text-slate-400" /><span>Copy Schedule</span></>
                  )}
                </button>
              </div>

              {/* Card 5: Schedule Overrides (Visible if items updated) */}
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveScheduleOverrides}
                className="w-full bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400 text-white font-bold text-sm py-3.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-xs"
              >
                <Save className="h-4.5 w-4.5" />
                <span>Save Schedule Changes</span>
              </button>

            </div>
          </div>
        </div>
      )}

      {/* Save Success Alert */}
      {showSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-100 p-6 flex flex-col items-center text-center gap-4 shadow-2xl animate-scaleUp">
            <div className="h-12 w-12 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center">
              <CheckCircle className="h-7 w-7" />
            </div>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-bold text-slate-900 text-base">Poster Request Saved!</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                The schedule overrides for {new Date(dateString).toLocaleDateString("en-US", { month: "short", day: "numeric" })} have been saved to Firestore.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSuccess(false)}
              className="w-full bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm rounded-xl py-2.5 transition-colors cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}



      {/* Add / Edit Doctor Drawer */}
      <AddDoctorModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingItem(null);
        }}
        onAdd={handleAddDoctor}
        onEdit={handleEditDoctor}
        editingItem={editingItem}
        departments={departments}
        doctors={doctors}
        existingItems={scheduleItems}
      />

      {/* Add Master Doctor Modal */}
      {isAddMasterDoctorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-100 p-6 flex flex-col gap-4 shadow-2xl animate-scaleUp">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2 text-teal-700">
                <User className="h-5 w-5" />
                <h3 className="font-bold text-slate-900 text-base">Add Doctor</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddMasterDoctorModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-50 text-slate-400 cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {masterDocError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs font-semibold text-red-650 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
                <span>{masterDocError}</span>
              </div>
            )}

            <form onSubmit={handleSaveMasterDoctor} className="flex flex-col gap-3.5">
              {/* Department */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Department
                  </label>
                  <button
                    type="button"
                    onClick={() => handleOpenFixDepartment("")}
                    className="text-[10px] font-bold text-teal-600 hover:text-teal-700 cursor-pointer"
                  >
                    + Add New Department
                  </button>
                </div>
                <select
                  value={masterDocDepartmentId}
                  onChange={(e) => {
                    if (e.target.value === "ADD_NEW_DEPT") {
                      handleOpenFixDepartment("");
                    } else {
                      setMasterDocDepartmentId(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 bg-white h-10 cursor-pointer"
                  required
                >
                  <option value="">Select Department</option>
                  <option value="ADD_NEW_DEPT" className="text-teal-600 font-bold">+ Add New Department...</option>
                  {departments
                    .filter((d) => d.id !== "dept_physiotherapy")
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nameEnglish} ({d.nameMalayalamUnicode}) {!d.nameMalayalamMVM ? "⚠️ Missing MVM" : ""}
                      </option>
                    ))}
                </select>
              </div>

              {/* Doctor Name */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Doctor Name (Malayalam)
                </label>
                <input
                  type="text"
                  value={masterDocName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMasterDocName(val);
                    if (!masterDocMVM || masterDocMVM === unicodeToMVM(masterDocName)) {
                      setMasterDocMVM(unicodeToMVM(val));
                    }
                  }}
                  placeholder="e.g. ഡോ. മേബിൾ ജോൺ"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 bg-white h-10"
                  required
                />
              </div>

              {/* Doctor Name MVM */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Doctor Name in MVM Code
                  </label>
                  {!masterDocMVM && (
                    <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded uppercase tracking-wider">
                      Required for poster
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={masterDocMVM}
                  onChange={(e) => setMasterDocMVM(e.target.value)}
                  placeholder="e.g. tUm. cmlp¬ IrjvW³"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 text-xs font-semibold text-slate-900 bg-white h-10 font-mono"
                />
              </div>

              {/* Qualification */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Qualification (English)
                </label>
                <input
                  type="text"
                  value={masterDocQualification}
                  onChange={(e) => setMasterDocQualification(e.target.value)}
                  placeholder="e.g. MBBS, MD"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 bg-white h-10"
                />
              </div>

              {/* Action buttons */}
              <div className="flex items-center justify-between gap-3 mt-3 pt-2 border-t border-slate-100">
                <Link
                  href="/designer/doctors"
                  target="_blank"
                  className="text-[11px] text-slate-400 hover:text-slate-600 font-medium transition-colors"
                >
                  Open Full Doctor Settings
                </Link>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddMasterDoctorModalOpen(false)}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={masterDocSaving}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    {masterDocSaving ? (
                      <>
                        <div className="h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-slate-900/90 text-white text-xs font-semibold px-4 py-3 rounded-2xl shadow-xl backdrop-blur-md animate-scaleUp border border-slate-700/50">
          <div className="h-6 w-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle className="h-4 w-4" />
          </div>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Validation Errors Modal */}
      {showValidationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-100 p-6 flex flex-col gap-4 shadow-2xl animate-scaleUp">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="font-bold text-slate-900 text-base">Validation Failed</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowValidationModal(false)}
                className="p-1 rounded-lg hover:bg-slate-50 text-slate-400 cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              We found missing MVM values required for poster generation. Please resolve them by following the links below:
            </p>

            <div className="max-h-60 overflow-y-auto flex flex-col gap-2.5 pr-1">
              {validationErrors.map((err, idx) => (
                <div key={idx} className="flex justify-between items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      {err.type === "doctor" ? "Doctor" : "Department"}
                    </span>
                    <span className="font-bold text-slate-800 truncate">{err.name}</span>
                    <span className="text-[10px] text-slate-500 font-medium">{err.field} is missing</span>
                  </div>
                  {err.field.includes("New Doctor") ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowValidationModal(false);
                        const match = scheduleItems.find((si) => si.id === err.id) || {
                          id: err.id,
                          doctorNameMalayalamUnicode: err.name,
                          doctorNameEnglish: err.name,
                        };
                        handleOpenAddMasterDoctor(match);
                      }}
                      className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg font-bold text-[10px] cursor-pointer transition-colors shadow-2xs"
                    >
                      Add Now
                    </button>
                  ) : err.type === "department" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowValidationModal(false);
                        handleOpenFixDepartment(err.id || err.name);
                      }}
                      className="shrink-0 bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 rounded-lg font-bold text-[10px] cursor-pointer transition-colors shadow-2xs"
                    >
                      Fix MVM
                    </button>
                  ) : (
                    <Link
                      href={err.path}
                      className="shrink-0 bg-teal-50 hover:bg-teal-100 text-teal-700 px-3 py-1.5 rounded-lg font-bold text-[10px] cursor-pointer transition-colors"
                    >
                      Edit Master
                    </Link>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowValidationModal(false)}
              className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs py-3 rounded-xl transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Inline Fix / Add Department Modal */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-100 p-6 flex flex-col gap-4 shadow-2xl animate-scaleUp">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2 text-teal-700">
                <Building className="h-5 w-5" />
                <h3 className="font-bold text-slate-900 text-base">
                  {editingDeptId ? "Fix Department MVM" : "Add New Department"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDeptModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-50 text-slate-400 cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {deptError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs font-semibold text-red-650 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
                <span>{deptError}</span>
              </div>
            )}

            <form onSubmit={handleSaveDeptModal} className="flex flex-col gap-3.5">
              {/* Department */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Department
                </label>
                <input
                  type="text"
                  placeholder="e.g. ജനറൽ ഒ.പി"
                  value={deptFormMalUni || deptFormEngName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDeptFormMalUni(val);
                    setDeptFormEngName(val);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 bg-white h-10"
                  required
                />
              </div>

              {/* Department MVM Code */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Department MVM Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. P\\dÄ saUnkn³"
                  value={deptFormMalMVM}
                  onChange={(e) => setDeptFormMalMVM(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 text-xs font-semibold text-slate-900 bg-white h-10 font-mono"
                  required
                />
              </div>

              {deptFormMalMVM && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-teal-50/50 border border-teal-100 text-xs">
                  <span className="text-[10px] font-bold text-teal-700 uppercase tracking-wider shrink-0">
                    Poster Font Preview:
                  </span>
                  <span
                    className="text-base text-teal-900 font-bold truncate"
                    style={{ fontFamily: "'MVMAthira-Bold', sans-serif" }}
                  >
                    {deptFormMalMVM}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 mt-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDeptModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deptSaving}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  {deptSaving ? (
                    <>
                      <div className="h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>{editingDeptId ? "Update MVM" : "Add Department"}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Poster Preview Modal */}
      {showPreviewModal && (() => {
        // Group items for preview
        const gpDepts: { [key: string]: any[] } = {};
        joinedItems.forEach((item) => {
          const deptName = item.departmentNameMalayalamMVM || "Other";
          if (showPhysiotherapy === false && (deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm¸n & dolm_nentäj³" || deptName === "^nknbmt¯d¸n & dolm_nentej³" || deptName === "^nknbmtXncm_n & dnhm_nentedj³")) return;
          if (!gpDepts[deptName]) gpDepts[deptName] = [];
          gpDepts[deptName].push(item);
        });
        const deptKeysCount = Object.keys(gpDepts).length;

        // Calculate natural height of the poster dynamically
        const previewDocRowHeight = deptKeysCount <= 3 ? 110 : deptKeysCount <= 5 ? 95 : 90;
        const rowGapVal = deptKeysCount <= 3 ? 36 : deptKeysCount <= 5 ? 24 : 20;

        let scheduleHeight = 0;
        Object.keys(gpDepts).forEach((deptName) => {
          const isPhysio = deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm¸n & dolm_nentäj³" || deptName === "^nknbmt¯d¸n & dolm_nentej³" || deptName === "^nknbmtXncm_n & dnhm_nentedj³";
          if (isPhysio) {
            scheduleHeight += 163;
          } else {
            const N = gpDepts[deptName].length;
            scheduleHeight += Math.max(120, 20 + N * (previewDocRowHeight + 24));
          }
        });

        if (deptKeysCount > 0) {
          scheduleHeight += (deptKeysCount - 1) * rowGapVal;
        }

        const posterHeight = Math.max(1600, 240 + scheduleHeight + 398 + 40);
        const baseWidth = previewContainerWidth > 0 ? previewContainerWidth : 450;
        const currentScale = (baseWidth / 1200) * previewZoom;
        const scaledWidth = 1200 * currentScale;
        const activeBaseHeight = posterLayout === "v2" ? v2PreviewHeight : posterHeight;
        const scaledHeight = activeBaseHeight * currentScale;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
            <div className="w-full max-w-4xl bg-white rounded-2xl md:rounded-3xl border border-slate-100 flex flex-col md:flex-row shadow-2xl relative overflow-hidden my-2 sm:my-8 max-h-[95vh] md:max-h-[90vh] animate-scaleUp animate-duration-200">

              {/* Left: Dynamic HTML display (scrollable if zoomed) */}
              <div
                ref={previewContainerRef}
                className="flex-1 bg-slate-950 flex flex-col items-center justify-start p-3 sm:p-6 min-h-[300px] sm:min-h-[400px] max-h-[60vh] md:max-h-[85vh] overflow-auto w-full"
              >
                {/* Style declaration for custom fonts in browser */}
                <style>{`
                @import url('https://fonts.cdnfonts.com/css/muller');

                @font-face {
                  font-family: 'MLKVShaji-Bold';
                  src: url('/fonts/mlkv-shaji/MLKVShaji-Bold.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'MLKVShaji-Normal';
                  src: url('/fonts/mlkv-shaji/MLKVShaji-Normal.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'MVMAthira-Bold';
                  src: url('/fonts/mvm-athira/MVMAthira-Bold.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'MVMAthira-Normal';
                  src: url('/fonts/mvm-athira/MVMAthira-Normal.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'MVMSankara-Bold';
                  src: url('/fonts/mvm-sankara/MVMSankara-Bold.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'MVMSankara-Normal';
                  src: url('/fonts/mvm-sankara/MVMSankara-Normal.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'BaseNeueTrial-SemiBold';
                  src: url('/fonts/base-neue-trial/BaseNeueTrial-SemiBold.ttf') format('truetype');
                }
                @font-face {
                  font-family: 'Gobold-Uplow';
                  src: url('/fonts/gobold/Gobold-Uplow.otf') format('opentype');
                }
                @font-face {
                  font-family: 'Gilmer-Regular';
                  src: url('/fonts/gilmer/Gilmer-Regular.otf') format('opentype');
                }
                @font-face {
                  font-family: 'Gilmer-Medium';
                  src: url('/fonts/gilmer/Gilmer-Medium.otf') format('opentype');
                }
                @font-face {
                  font-family: 'Gilmer-Bold';
                  src: url('/fonts/gilmer/Gilmer-Bold.otf') format('opentype');
                }
              `}</style>
                <div
                  className={`transition-transform duration-200 origin-top md:origin-center shadow-2xl relative overflow-hidden rounded-lg shrink-0 my-0 md:my-auto ${
                    posterLayout === "v2" ? "bg-white" : "bg-[#F3EFE9]"
                  }`}
                  style={{
                    width: `${scaledWidth}px`,
                    height: `${scaledHeight}px`,
                  }}
                >
                  {posterLayout === "v2" ? (
                    /* V2 Poster Live Preview (dynamic height with 50px gaps) */
                    <div
                      ref={v2PreviewRef}
                      className="absolute top-0 left-0 bg-white flex flex-col"
                      style={{
                        width: "1200px",
                        gap: "50px",
                        transform: `scale(${currentScale})`,
                        transformOrigin: "top left",
                        backgroundImage: "url('/Background-V2.png')",
                        backgroundSize: "cover",
                        backgroundPosition: "center top",
                        backgroundRepeat: "no-repeat",
                        fontFamily: "'Gilmer-Regular', sans-serif",
                        paddingTop: "44px",
                        paddingBottom: "44px",
                      }}
                    >
                      {/* Header-V2 with centered Malayalam date in dark pill */}
                      <div className="relative w-full shrink-0">
                        <img src="/Header-V2.png" alt="Header Banner" className="w-full h-auto block" />
                        <div
                          className="absolute flex items-center justify-center text-white pointer-events-none"
                          style={{
                            left: `calc(34.5% - ${datePositionX - 80}px)`,
                            width: "35.5%",
                            top: `calc(79% + ${datePositionY - 80}px)`,
                            transform: "translateY(-50%)",
                            fontFamily: "'MVMAthira-Bold', sans-serif",
                            fontSize: "38px",
                            lineHeight: 1,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <span style={{ transform: "translateY(-5px)", display: "inline-block" }}>
                            {mvmDate}
                          </span>
                        </div>
                      </div>

                      {/* Middle Schedule Table + Physiotherapy */}
                      <div className="flex flex-col" style={{ padding: "0 55px" }}>
                        {(() => {
                          const v2Groups: { [key: string]: any[] } = {};
                          let physioRow: { name: string; item: any } | null = null;
                          joinedItems.forEach((item) => {
                            const deptName = item.departmentNameMalayalamMVM || item.departmentNameEnglish || "Other";
                            const isPhys =
                              item.itemType === "fixed_service" ||
                              item.departmentId === "dept_physiotherapy" ||
                              deptName === "^nkntbmsXdm]n & dnlm_nentäj³" ||
                              deptName === "^nkntbmsXdm¸n & dolm_nentäj³" ||
                              deptName === "^nknbmt¯d¸n & dolm_nentej³" ||
                              deptName === "^nknbmtXncm_n & dnhm_nentedj³" ||
                              deptName.toLowerCase().includes("physiotherapy");
                            if (isPhys) {
                              if (showPhysiotherapy !== false && !physioRow) {
                                physioRow = { name: deptName, item };
                              }
                              return;
                            }
                            if (!v2Groups[deptName]) v2Groups[deptName] = [];
                            v2Groups[deptName].push(item);
                          });

                          const v2DeptKeys = Object.keys(v2Groups);
                          const v2DeptSize = 40;
                          const v2DocSize = 50;
                          const v2QualSize = 24;
                          const v2TimeSize = 27;
                          const v2PadY = 18;

                          return (
                            <>
                              <div className="relative w-full">
                                {/* Continuous vertical divider lines */}
                                <div
                                  style={{
                                    position: "absolute",
                                    left: "230px",
                                    top: 0,
                                    bottom: 0,
                                    width: "1.5px",
                                    backgroundColor: "rgba(53, 62, 74, 0.35)",
                                    zIndex: 2,
                                  }}
                                />
                                <div
                                  style={{
                                    position: "absolute",
                                    right: "295px",
                                    top: 0,
                                    bottom: 0,
                                    width: "1.5px",
                                    backgroundColor: "rgba(53, 62, 74, 0.35)",
                                    zIndex: 2,
                                  }}
                                />

                                {v2DeptKeys.map((deptName, deptIdx) => {
                                  const deptItems = v2Groups[deptName];
                                  const isAlt = deptIdx % 2 === 1;
                                  return (
                                    <div
                                      key={deptName}
                                      className="grid w-full relative"
                                      style={{
                                        gridTemplateColumns: "230px 1fr",
                                        backgroundColor: isAlt ? "rgba(255, 255, 255, 0.62)" : "transparent",
                                      }}
                                    >
                                      <div
                                        className="flex items-center justify-start"
                                        style={{ padding: `${v2PadY}px 22px ${v2PadY}px 14px` }}
                                      >
                                        <span
                                          style={{
                                            fontFamily: "'MVMSankara-Bold', 'MVMAthira-Bold', sans-serif",
                                            color: "#01A9B1",
                                            fontSize: `${v2DeptSize}px`,
                                            lineHeight: 0.95,
                                            wordBreak: "keep-all",
                                            overflowWrap: "break-word",
                                            transform: "translateY(-5px)",
                                            display: "inline-block",
                                          }}
                                        >
                                          {deptName}
                                        </span>
                                      </div>

                                      <div className="flex flex-col w-full">
                                        {deptItems.map((item) => {
                                          let docName =
                                            item.doctorNameMalayalamMVM ||
                                            item.doctorNameEnglish ||
                                            item.doctorNameMalayalamUnicode ||
                                            "[Missing Name]";
                                          let qual = (item.doctorQualificationEnglish || "").trim();
                                          if (qual === "-" || qual === "—" || qual.toLowerCase() === "nil" || qual.toLowerCase() === "none") {
                                            qual = "";
                                          }
                                          const isGeneralOp =
                                            item.departmentId === "dept_general_op" ||
                                            (deptName &&
                                              ((deptName.includes("PÈW¬") && deptName.includes("OP")) ||
                                                (deptName.includes("ജനറൽ") && (deptName.includes("ഒ.പി") || deptName.includes("ഒ പി") || deptName.includes("OP"))) ||
                                                (deptName.toLowerCase().includes("general") && deptName.toLowerCase().includes("op"))));
                                          if (docName === "RMO" || (isGeneralOp && (docName === "[Missing Name]" || !docName))) {
                                            docName = "RMO";
                                            qual = "";
                                          }
                                          const cleanName = (name: string) => name.toLowerCase().replace(/^(dr|tum)\.?\s*/, "").trim();
                                          const isEnglish =
                                            docName === "RMO" ||
                                            docName.startsWith("Dr.") ||
                                            (item.doctorNameEnglish && cleanName(docName) === cleanName(item.doctorNameEnglish));
                                          const timeStr = `${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;

                                          return (
                                            <div
                                              key={item.id}
                                              className="grid items-center relative"
                                              style={{ gridTemplateColumns: "1fr 295px" }}
                                            >
                                              <span
                                                style={{
                                                  position: "absolute",
                                                  left: "-4.25px",
                                                  top: "50%",
                                                  transform: "translateY(-50%)",
                                                  width: "10px",
                                                  height: "10px",
                                                  borderRadius: "50%",
                                                  backgroundColor: "#01A9B1",
                                                  zIndex: 3,
                                                }}
                                              />
                                              <span
                                                style={{
                                                  position: "absolute",
                                                  right: "290.75px",
                                                  top: "50%",
                                                  transform: "translateY(-50%)",
                                                  width: "10px",
                                                  height: "10px",
                                                  borderRadius: "50%",
                                                  backgroundColor: "#01A9B1",
                                                  zIndex: 3,
                                                }}
                                              />
                                              <div
                                                className="flex flex-col justify-center"
                                                style={{ padding: `${v2PadY}px 24px ${v2PadY}px 38px` }}
                                              >
                                                <div
                                                  style={{
                                                    fontFamily: isEnglish ? "'Muller', sans-serif" : "'MLKVShaji-Bold', sans-serif",
                                                    fontWeight: isEnglish ? 600 : "bold",
                                                    fontSize: isEnglish ? "44px" : `${v2DocSize}px`,
                                                    color: "#0D0E3C",
                                                    lineHeight: 1.0,
                                                    transform: "translateY(-4px)",
                                                  }}
                                                >
                                                  {docName}
                                                </div>
                                                {qual && (
                                                  <div
                                                    style={{
                                                      fontFamily: "'Gilmer-Medium', sans-serif",
                                                      color: "rgba(53, 62, 74, 0.72)",
                                                      marginTop: "5px",
                                                      lineHeight: 1.05,
                                                      fontSize: `${v2QualSize}px`,
                                                      wordBreak: "break-word",
                                                    }}
                                                  >
                                                    {qual}
                                                  </div>
                                                )}
                                              </div>
                                              <div
                                                className="flex items-center justify-start"
                                                style={{ padding: `${v2PadY}px 10px ${v2PadY}px 34px` }}
                                              >
                                                <span
                                                  style={{
                                                    fontFamily: "'BaseNeueTrial-SemiBold', sans-serif",
                                                    color: "#1e1e1e",
                                                    fontSize: `${v2TimeSize}px`,
                                                    lineHeight: 1,
                                                    whiteSpace: "nowrap",
                                                  }}
                                                >
                                                  {timeStr}
                                                </span>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {physioRow && (() => {
                                const pRow = physioRow as { name: string; item: any };
                                const pStart = pRow.item?.startTime || "09:00";
                                const pEnd = pRow.item?.endTime === "17:00" ? "17:00" : pRow.item?.endTime || "17:00";
                                const pTime = `${formatTime12(pStart)} - ${formatTime12(pEnd)}`;
                                return (
                                  <div
                                    className="w-full flex items-center justify-between gap-[20px]"
                                    style={{
                                      marginTop: "28px",
                                      background: "rgba(255, 255, 255, 0.78)",
                                      border: "1.5px solid rgba(53, 62, 74, 0.45)",
                                      borderRadius: "22px",
                                      padding: "14px 18px 14px 36px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        fontFamily: "'MVMSankara-Bold', 'MVMAthira-Bold', sans-serif",
                                        color: "#01A9B1",
                                        fontSize: "42px",
                                        lineHeight: 1.0,
                                        transform: "translateY(-5px)",
                                      }}
                                    >
                                      {pRow.name}
                                    </div>
                                    <div
                                      style={{
                                        backgroundColor: "#01A9B1",
                                        color: "#FFFFFF",
                                        borderRadius: "16px",
                                        padding: "16px 32px",
                                        fontFamily: "'BaseNeueTrial-SemiBold', sans-serif",
                                        fontSize: "33px",
                                        lineHeight: 1,
                                        whiteSpace: "nowrap",
                                        flexShrink: 0,
                                      }}
                                    >
                                      {pTime}
                                    </div>
                                  </div>
                                );
                              })()}
                            </>
                          );
                        })()}
                      </div>

                      {/* Footer-V2 */}
                      <div style={{ padding: "0 55px" }} className="shrink-0">
                        <img src="/Footer-V2.png" alt="Footer Banner" className="w-full h-auto block" />
                      </div>
                    </div>
                  ) : (
                    /* V1 Poster Live Preview (preserved for superadmin selection) */
                    <div
                      className="absolute top-0 left-0 bg-[#F3EFE9]"
                      style={{
                        width: "1200px",
                        height: `${posterHeight}px`,
                        transform: `scale(${currentScale})`,
                        transformOrigin: "top left",
                        backgroundImage: "url('/Header 2.png')",
                        backgroundSize: "100% auto",
                        backgroundPosition: "top center",
                        backgroundRepeat: "no-repeat",
                        fontFamily: "'Gilmer-Regular', sans-serif",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        padding: "240px 35px 45px 35px",
                        position: "relative",
                      }}
                    >
                    {/* Date overlay absolute positioned */}
                    <div
                      className="absolute flex flex-col justify-center text-white"
                      style={{
                        right: `${datePositionX}px`,
                        top: `${datePositionY}px`,
                        width: "210px",
                        height: "98px",
                        fontFamily: "'MVMAthira-Bold', sans-serif",
                        fontSize: "34px",
                        fontWeight: "bold",
                        lineHeight: 0.85,
                        textAlign: "left"
                      }}
                    >
                      <span style={{ fontFamily: "'MVMAthira-Bold', sans-serif", fontSize: "34px", fontWeight: "bold", lineHeight: 0.85, whiteSpace: "nowrap" }}>{calDayMonth}</span>
                      <span style={{ fontFamily: "'MVMAthira-Bold', sans-serif", fontSize: "34px", fontWeight: "bold", lineHeight: 0.85, marginTop: "0px", whiteSpace: "nowrap" }}>{calYearWeekday}</span>
                    </div>

                    {/* Dynamic Schedule Area */}
                    <div
                      className="flex flex-col justify-center"
                      style={{
                        flex: 1,
                        gap: deptKeysCount <= 3 ? "36px" : deptKeysCount <= 5 ? "24px" : "20px",
                        margin: "15px 0 25px 0"
                      }}
                    >
                      {(() => {
                        const previewDeptKeys = Object.keys(gpDepts);
                        const previewDocRowHeight = deptKeysCount <= 3 ? "110px" : deptKeysCount <= 5 ? "95px" : "90px";

                        return previewDeptKeys.map((deptName) => {
                          const deptItems = gpDepts[deptName];
                          const isPhysio = deptName === "^nkntbmsXdm]n & dnlm_nentäj³" || deptName === "^nkntbmsXdm¸n & dolm_nentäj³" || deptName === "^nknbmt¯d¸n & dolm_nentej³" || deptName === "^nknbmtXncm_n & dnhm_nentedj³";

                          if (isPhysio) {
                            return (
                              <div
                                key={deptName}
                                className="w-full bg-white border border-[#E4E7EB] rounded-[24px] overflow-hidden grid"
                                style={{ gridTemplateColumns: "1fr 285px", height: "163px" }}
                              >
                                <div
                                  className="py-[15px] px-[30px] flex items-center justify-start text-[#148C8C] font-bold text-[50px] leading-[0.7] overflow-hidden"
                                  style={{ fontFamily: "'MVMAthira-Bold', sans-serif" }}
                                >
                                  <span style={{ transform: "translateY(-14px)", display: "inline-block", width: "100%" }}>{deptName}</span>
                                </div>
                                <div className="bg-[#577C8E] flex flex-col items-center justify-center py-[4px] px-[15px]">
                                  <div
                                    className="bg-[#148C8C] text-white rounded-[8px] py-[2px] px-[12px] flex flex-col items-center justify-center text-center shadow-[0_2px_6px_rgba(20,140,140,0.15)] mb-[12px]"
                                    style={{ fontFamily: "'MVMAthira-Bold', sans-serif" }}
                                  >
                                    <span className="text-[32px] leading-[1.15]" style={{ transform: "translateY(-8px)", display: "inline-block" }}>FÃm Znhkhpw</span>
                                    <span className="text-[32px] leading-[1.15]" style={{ transform: "translateY(-8px)", display: "inline-block" }}>(RmbÀ Ah[n)</span>
                                  </div>
                                  <span
                                    className="text-[27px] text-white leading-none"
                                    style={{ fontFamily: "'Gobold-Uplow', sans-serif", fontWeight: "normal" }}
                                  >
                                    9:00 AM - 6:00 PM
                                  </span>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={deptName}
                              className="grid"
                              style={{
                                gridTemplateColumns: "310px 535px 285px",
                                width: "100%"
                              }}
                            >
                              <div className="flex items-center justify-center">
                                <div
                                  className="bg-[#577C8E] text-white rounded-l-[24px] w-full h-[120px] flex items-center justify-start py-[15px] px-[20px] text-left leading-[1.0] font-bold shadow-[0_4px_10px_rgba(74,107,130,0.15)] overflow-hidden"
                                  style={{
                                    fontFamily: "'MVMAthira-Bold', sans-serif",
                                    fontSize: "42px",
                                    whiteSpace: "normal",
                                    wordBreak: "keep-all",
                                    overflowWrap: "break-word"
                                  }}
                                >
                                  <span style={{ transform: "translateY(-10px)", display: "inline-block", width: "100%" }}>{deptName}</span>
                                </div>
                              </div>

                              {/* Middle: Doctors Card */}
                              <div
                                className="bg-white border-y border-[#E4E7EB] py-[10px] px-[35px] flex flex-col justify-around shadow-[0_4px_12px_rgba(0,0,0,0.02)]"
                              >
                                {deptItems.map((item, idx) => {
                                  let docName = item.doctorNameMalayalamMVM || item.doctorNameEnglish || item.doctorNameMalayalamUnicode || "[Missing Name]";
                                  let qual = item.doctorQualificationEnglish || "";

                                  // Check if department is General OP
                                  const isGeneralOp =
                                    item.departmentId === "dept_general_op" ||
                                    (deptName && (
                                      (deptName.includes("PÈW¬") && deptName.includes("OP")) ||
                                      (deptName.includes("ജനറൽ") && (deptName.includes("ഒ.പി") || deptName.includes("ഒ പി") || deptName.includes("OP"))) ||
                                      (deptName.toLowerCase().includes("general") && deptName.toLowerCase().includes("op"))
                                    )) ||
                                    (item.departmentNameEnglish &&
                                      item.departmentNameEnglish.toLowerCase().includes("general") &&
                                      item.departmentNameEnglish.toLowerCase().includes("op")
                                    ) ||
                                    (item.departmentNameMalayalamUnicode &&
                                      item.departmentNameMalayalamUnicode.includes("ജനറൽ") &&
                                      (item.departmentNameMalayalamUnicode.includes("ഒ.പി") || item.departmentNameMalayalamUnicode.includes("ഒ പി") || item.departmentNameMalayalamUnicode.includes("OP"))
                                    );
                                  if (docName === "RMO" || (isGeneralOp && (docName === "[Missing Name]" || !docName))) {
                                    docName = "RMO";
                                    qual = "";
                                  }

                                  // Determine if the displayed name is in English
                                  const cleanName = (name: string) => name.toLowerCase().replace(/^(dr|tum)\.?\s*/, "").trim();
                                  const isEnglish = docName === "RMO" ||
                                    docName.startsWith("Dr.") ||
                                    (item.doctorNameEnglish && cleanName(docName) === cleanName(item.doctorNameEnglish));

                                  // Apply Muller font styling for English names
                                  const docFontFamily = isEnglish ? "'Muller', sans-serif" : "'MLKVShaji-Bold', sans-serif";
                                  const docFontSizeStyle = isEnglish ? "44px" : "50px";
                                  const docFontWeightStyle = isEnglish ? "normal" : "bold";

                                  return (
                                    <React.Fragment key={item.id}>
                                      {idx > 0 && <div className="h-[1px] bg-[#E2E8F0] w-full" />}
                                      <div
                                        className="flex flex-col justify-center"
                                        style={{ minHeight: previewDocRowHeight, padding: "12px 0", transform: "translateY(-8px)" }}
                                      >
                                        <div
                                          className="text-[#305C71] leading-[1.0]"
                                          style={{
                                            fontFamily: docFontFamily,
                                            fontSize: docFontSizeStyle,
                                            fontWeight: docFontWeightStyle as any
                                          }}
                                        >
                                          {docName}
                                        </div>
                                        {qual && (
                                          <div
                                            className="text-[#95B6C7] mt-[6px] leading-[0.9]"
                                            style={{
                                              fontFamily: "'Gilmer-Medium', sans-serif",
                                              fontSize: "24px",
                                              wordBreak: "break-word"
                                            }}
                                          >
                                            {qual}
                                          </div>
                                        )}
                                      </div>
                                    </React.Fragment>
                                  );
                                })}
                              </div>

                              {/* Right: Time Badges */}
                              <div
                                className="flex flex-col h-full"
                                style={deptItems.length > 1 ? { gap: "12px" } : {}}
                              >
                                {deptItems.map((item) => {
                                  const timeStr = `${formatTime12(item.startTime)} - ${formatTime12(item.endTime)}`;
                                  const borderRadius = deptItems.length === 1 ? "0 24px 24px 0" : "0 20px 20px 0";
                                  return (
                                    <div key={item.id} className="flex flex-1 w-full">
                                      <div
                                        className="bg-[#577C8E] text-white w-full h-full flex items-center justify-center text-center p-[10px] shadow-[0_4px_10px_rgba(74,107,130,0.15)]"
                                        style={{
                                          borderRadius,
                                          fontFamily: "'Gobold-Uplow', sans-serif",
                                          fontSize: "27px",
                                          fontWeight: "normal"
                                        }}
                                      >
                                        <span>{timeStr}</span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>

                    {/* Footer */}
                    <div className="w-full h-[353px]">
                      <img src="/footer.png" className="w-full h-full object-fill" alt="Footer" />
                    </div>
                  </div>
                  )}
                </div>
              </div>

              {/* Right: Controls & Info */}
              <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-slate-100 p-6 flex flex-col justify-between bg-slate-50/50">
                <div className="flex flex-col gap-5">
                  <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Preview</span>
                      <h3 className="font-bold text-slate-900 text-base">Poster Live Preview</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPreviewModal(false)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-450 cursor-pointer"
                    >
                      <X className="h-4.5 w-4.5" />
                    </button>
                  </div>

                  {/* Adjust Date Position Option Panel */}
                  <div className="bg-slate-100 border border-slate-200/60 rounded-xl p-3 flex flex-col gap-2.5">
                    <div className="flex justify-between items-center">
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                        Adjust Date Position
                      </span>
                      <button
                        type="button"
                        disabled={isSavingPosition}
                        onClick={handleSavePosition}
                        className="text-[9px] text-teal-600 hover:text-teal-700 font-bold cursor-pointer flex items-center gap-0.5 bg-white border border-slate-200 px-1.5 py-0.5 rounded shadow-2xs transition-colors h-6"
                      >
                        {positionSavedFeedback ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>Saved!</span>
                          </>
                        ) : (
                          <span>{isSavingPosition ? "Saving..." : "Save"}</span>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex justify-between text-[8px] font-semibold text-slate-400">
                          <span>Top Offset (Y)</span>
                          <span className="font-bold text-slate-650">{datePositionY}px</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="400"
                          value={datePositionY}
                          onChange={(e) => {
                            setDatePositionY(parseInt(e.target.value, 10));
                            setIsPosterOutdated(true);
                          }}
                          className="w-full accent-teal-600 cursor-pointer h-1 bg-slate-200 rounded-lg appearance-none"
                        />
                      </div>

                      <div className="flex flex-col gap-0.5">
                        <div className="flex justify-between text-[8px] font-semibold text-slate-400">
                          <span>Right Offset (X)</span>
                          <span className="font-bold text-slate-650">{datePositionX}px</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="400"
                          value={datePositionX}
                          onChange={(e) => {
                            setDatePositionX(parseInt(e.target.value, 10));
                            setIsPosterOutdated(true);
                          }}
                          className="w-full accent-teal-600 cursor-pointer h-1 bg-slate-200 rounded-lg appearance-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Zoom Controls */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-455 uppercase shrink-0 pr-1">Zoom</span>
                    <button
                      type="button"
                      disabled={previewZoom <= 0.75}
                      onClick={() => setPreviewZoom((z) => z - 0.25)}
                      className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center font-bold hover:bg-slate-50 text-slate-600 disabled:opacity-40 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="text-xs font-semibold text-slate-700 font-mono w-10 text-center">
                      {Math.round(previewZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      disabled={previewZoom >= 2.0}
                      onClick={() => setPreviewZoom((z) => z + 0.25)}
                      className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center font-bold hover:bg-slate-50 text-slate-600 disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-col gap-2.5 mt-6 md:mt-0">
                  <button
                    type="button"
                    disabled={isDownloadingPNG || generating}
                    onClick={handleDownloadPNG}
                    className="w-full bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-xs"
                  >
                    {isDownloadingPNG || generating ? (
                      <>
                        <div className="h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>{isDownloadingPNG ? "Downloading..." : "Regenerating..."}</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        <span>
                          {isSundayDate
                            ? isPosterOutdated
                              ? "Download Poster (Regenerating)"
                              : "Download Poster"
                            : isPosterOutdated
                            ? "Download Both Posters (Regenerating)"
                            : "Download Both Posters"}
                        </span>
                      </>
                    )}
                  </button>

                  {status !== "completed" && (
                    <button
                      type="button"
                      onClick={async () => {
                        await handleUpdateStatus("completed");
                        setShowPreviewModal(false);
                      }}
                      className="w-full bg-slate-900 hover:bg-black text-white font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Check className="h-4 w-4" />
                      <span>Confirm Completion</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// Icon fallbacks inside file for portability
function AlertTriangleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export default function RequestDetailsPage() {
  return (
    <Suspense fallback={
      <div className="flex flex-col items-center justify-center min-h-[50vh] bg-white">
        <div className="h-6 w-6 border-2 border-teal-600 border-t-transparent rounded-full animate-spin"></div>
        <span className="text-xs text-slate-400 font-semibold mt-2">Loading content workspace...</span>
      </div>
    }>
      <RequestDetailsContent />
    </Suspense>
  );
}

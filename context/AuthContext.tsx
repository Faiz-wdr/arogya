"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { User, onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { setCurrentTenantId } from "@/lib/services/db";

const SUPER_ADMIN_EMAIL = "faiz@arogya.com";

export interface UserProfile {
  name: string;
  email: string;
  role: "staff" | "designer" | "superadmin";
  isActive: boolean;
  isDeleted?: boolean;
  tenantId?: string;
  posterLayout?: "v1" | "v2";
  createdAt: any;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  authError: null,
  logout: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let unsubscribeDoc: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (unsubscribeDoc) {
        unsubscribeDoc();
        unsubscribeDoc = null;
      }

      if (firebaseUser) {
        setAuthError(null);
        // Fetch and listen to user profile in Firestore
        const userDocRef = doc(db, "users", firebaseUser.uid);
        const isSuperAdmin = firebaseUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
        try {
          const userDoc = await getDoc(userDocRef);

          if (!userDoc.exists()) {
            if (isSuperAdmin) {
              const superProfile: UserProfile = {
                name: "Faiz (Super Admin)",
                email: SUPER_ADMIN_EMAIL,
                role: "superadmin",
                isActive: true,
                tenantId: "arogya",
                posterLayout: "v2",
                createdAt: serverTimestamp(),
              };
              await setDoc(userDocRef, superProfile);
            } else {
              // Auto-provision user as staff if no profile document exists yet
              const defaultProfile: UserProfile = {
                name: firebaseUser.displayName || firebaseUser.email?.split("@")[0] || "Hospital Staff",
                email: firebaseUser.email || "",
                role: "staff",
                isActive: true,
                tenantId: "arogya",
                posterLayout: "v2",
                createdAt: serverTimestamp(),
              };
              await setDoc(userDocRef, defaultProfile);
            }
          } else {
            const existingData = userDoc.data() as UserProfile;
            if (existingData?.isDeleted && !isSuperAdmin) {
              await signOut(auth);
              setUser(null);
              setProfile(null);
              setAuthError("This account has been removed by the administrator.");
              setLoading(false);
              return;
            }
            if (isSuperAdmin && existingData?.role !== "superadmin") {
              await setDoc(
                userDocRef,
                { role: "superadmin", isActive: true },
                { merge: true }
              );
            }
          }

          // Real-time listener for user profile changes
          unsubscribeDoc = onSnapshot(
            userDocRef,
            (snapshot) => {
              if (snapshot.exists()) {
                const data = snapshot.data() as UserProfile;
                if (data?.isDeleted && !isSuperAdmin) {
                  signOut(auth).catch(() => {});
                  setUser(null);
                  setProfile(null);
                  setAuthError("This account has been removed by the administrator.");
                } else {
                  setCurrentTenantId(data.tenantId || "arogya");
                  setProfile(data);
                }
              } else {
                setCurrentTenantId("arogya");
                setProfile(null);
              }
              setLoading(false);
            },
            (error) => {
              console.error("Error listening to profile changes:", error);
              setAuthError(error?.message || "Failed to load user profile.");
              setLoading(false);
            }
          );
        } catch (error: any) {
          console.error("Error fetching user profile:", error);
          setAuthError(error?.message || "Failed to load user profile.");
          setProfile(null);
          setLoading(false);
        }
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeDoc) {
        unsubscribeDoc();
      }
    };
  }, []);

  const logout = async () => {
    setLoading(true);
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setLoading(false);
  };

  const isDisabledUser = Boolean(
    !loading && user && profile && profile.isActive === false && profile.role !== "superadmin"
  );

  return (
    <AuthContext.Provider value={{ user, profile, loading, authError, logout }}>
      {children}
      {isDisabledUser && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-100 p-6 shadow-2xl flex flex-col items-center text-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 font-bold text-xl">
              !
            </div>
            <div className="flex flex-col gap-1.5">
              <h3 className="text-base font-bold text-slate-900">Subscription Ended</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Your subscription has ended. Please contact your service provider to renew your access.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await logout();
                if (typeof window !== "undefined") {
                  window.location.href = "/login";
                }
              }}
              className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs py-3 rounded-xl transition-colors cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

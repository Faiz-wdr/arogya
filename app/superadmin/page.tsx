"use client";

import React, { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  StaffUserProfile,
  fetchAllUsers,
  updateUserAccess,
  updateUserPosterLayout,
  createHospitalUser,
  deleteHospitalUser,
} from "@/lib/services/db";
import {
  ShieldCheck,
  UserPlus,
  Trash2,
  Search,
  LogOut,
  CheckCircle2,
  Ban,
  Building2,
  Eye,
  EyeOff,
  X,
  AlertTriangle,
} from "lucide-react";

export default function SuperAdminPage() {
  const router = useRouter();
  const { user, profile, loading, logout } = useAuth();

  const [usersList, setUsersList] = useState<StaffUserProfile[]>([]);
  const [fetching, setFetching] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [actionBusyUid, setActionBusyUid] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Add User Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<"designer" | "staff">("designer");
  const [newLayout, setNewLayout] = useState<"v1" | "v2">("v2");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Delete Confirmation Modal & Long-Press Reveal
  const [deleteTarget, setDeleteTarget] = useState<StaffUserProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [revealedDeleteUid, setRevealedDeleteUid] = useState<string | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startLongPress = (uid: string, e: React.MouseEvent | React.TouchEvent) => {
    const targetEl = e.target as HTMLElement;
    if (targetEl.closest("button, select, input")) return;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setRevealedDeleteUid(uid);
    }, 500);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push("/login");
      } else if (profile && profile.role !== "superadmin") {
        if (profile.role === "designer") {
          router.push("/designer");
        } else if (profile.role === "staff") {
          router.push("/staff/schedule");
        } else {
          router.push("/login");
        }
      }
    }
  }, [user, profile, loading, router]);

  const loadUsers = async () => {
    setFetching(true);
    try {
      const list = await fetchAllUsers();
      setUsersList(list.filter((u) => u.role !== "superadmin" && u.email?.toLowerCase() !== "faiz@arogya.com"));
    } catch (err) {
      console.error("Failed to load users:", err);
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (!loading && user && profile?.role === "superadmin") {
      loadUsers();
    }
  }, [loading, user, profile]);

  if (loading || !user || !profile || profile.role !== "superadmin") {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-white">
        <div className="flex flex-col items-center gap-3">
          <img src="/favicon.svg" alt="Arogya Logo" className="h-12 w-12 animate-pulse object-contain" />
          <span className="text-sm font-medium text-slate-500">Loading Super Admin Portal...</span>
        </div>
      </div>
    );
  }

  const handleToggleAccess = async (target: StaffUserProfile) => {
    setActionBusyUid(target.uid);
    const nextState = !target.isActive;
    try {
      await updateUserAccess(target.uid, nextState);
      setUsersList((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, isActive: nextState } : u))
      );
      showToast(
        `${target.name} access ${nextState ? "enabled" : "disabled"}.`
      );
    } catch (err: any) {
      alert("Failed to update user access: " + (err.message || err));
    } finally {
      setActionBusyUid(null);
    }
  };

  const handleChangeLayout = async (target: StaffUserProfile, layout: "v1" | "v2") => {
    setActionBusyUid(target.uid);
    try {
      await updateUserPosterLayout(target.uid, layout);
      setUsersList((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, posterLayout: layout } : u))
      );
      showToast(`${target.name} poster template set to ${layout.toUpperCase()}.`);
    } catch (err: any) {
      alert("Failed to update poster template: " + (err.message || err));
    } finally {
      setActionBusyUid(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!newName.trim() || !newEmail.trim() || newPassword.length < 6) {
      setCreateError("Please enter a name, valid email, and password (at least 6 characters).");
      return;
    }

    setCreating(true);
    try {
      await createHospitalUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        posterLayout: newLayout,
      });
      setIsAddModalOpen(false);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      setNewRole("designer");
      setNewLayout("v2");
      await loadUsers();
      showToast("New hospital/clinic user added successfully.");
    } catch (err: any) {
      let msg = err.message || "Failed to create user.";
      if (err.code === "auth/email-already-in-use") {
        msg = "An account with this email already exists.";
      } else if (err.code === "auth/invalid-email") {
        msg = "Please enter a valid email address.";
      } else if (err.code === "auth/weak-password") {
        msg = "Password should be at least 6 characters.";
      }
      setCreateError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteHospitalUser(deleteTarget.uid);
      setUsersList((prev) => prev.filter((u) => u.uid !== deleteTarget.uid));
      showToast(`${deleteTarget.name} removed.`);
      setDeleteTarget(null);
    } catch (err: any) {
      alert("Failed to delete user: " + (err.message || err));
    } finally {
      setDeleting(false);
    }
  };

  const filteredUsers = usersList.filter((u) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      (u.name || "").toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q)
    );
  });

  const activeCount = usersList.filter((u) => u.isActive).length;
  const disabledCount = usersList.filter((u) => !u.isActive).length;

  return (
    <div className="min-h-screen bg-slate-50/70 font-sans text-slate-900 antialiased">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-100">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-9 w-9 rounded-xl bg-teal-50 border border-teal-100">
              <ShieldCheck className="h-5 w-5 text-teal-600" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-slate-900 leading-tight">Super Admin</span>
              <span className="text-[11px] text-slate-400 font-medium">{profile.email}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setIsAddModalOpen(true);
              }}
              className="bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add User</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
              className="bg-white hover:bg-red-50 border border-slate-200 text-slate-600 hover:text-red-600 font-bold text-xs px-3 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
        {toast && (
          <div className="p-3.5 rounded-xl bg-teal-600 text-white text-xs font-bold shadow-lg flex items-center justify-between">
            <span>{toast}</span>
          </div>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="bg-white rounded-2xl border border-slate-100 p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Users</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{usersList.length}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-500">
              <Building2 className="h-5 w-5" />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Access</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1">{activeCount}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Disabled</p>
              <p className="text-2xl font-bold text-red-600 mt-1">{disabledCount}</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-red-50 flex items-center justify-center text-red-500">
              <Ban className="h-5 w-5" />
            </div>
          </div>
        </div>

        {/* Users Control Table */}
        <section className="bg-white rounded-2xl border border-slate-100 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">User & Clinic Control</h2>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name or email..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 bg-white"
              />
            </div>
          </div>

          {fetching ? (
            <div className="p-10 text-center text-xs text-slate-400 font-medium">
              Loading users...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400 font-medium">
              No users found. Click &ldquo;Add User&rdquo; to create a new Hospital or Clinic account.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredUsers.map((u) => {
                const layout = u.posterLayout === "v1" ? "v1" : "v2";
                const isBusy = actionBusyUid === u.uid;
                const isIsolated = Boolean(u.tenantId && u.tenantId !== "arogya");

                return (
                  <div
                    key={u.uid}
                    onMouseDown={(e) => startLongPress(u.uid, e)}
                    onMouseUp={cancelLongPress}
                    onMouseLeave={cancelLongPress}
                    onTouchStart={(e) => startLongPress(u.uid, e)}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    onClick={(e) => {
                      if (revealedDeleteUid && revealedDeleteUid !== u.uid && !(e.target as HTMLElement).closest("button")) {
                        setRevealedDeleteUid(null);
                      }
                    }}
                    className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors select-none"
                  >
                    {/* User Info */}
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 truncate">{u.name}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                            u.role === "designer"
                              ? "bg-teal-50 text-teal-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {u.role}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                            isIsolated
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {isIsolated ? "Own Doctors & Dept" : "Arogya Main"}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 truncate">{u.email}</span>
                    </div>

                    {/* Controls */}
                    <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                      {/* Poster Template Selector */}
                      <div className="flex items-center bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5">
                        <select
                          value={layout}
                          disabled={isBusy}
                          onChange={(e) => handleChangeLayout(u, e.target.value as "v1" | "v2")}
                          className="bg-transparent text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
                          aria-label={`Poster template for ${u.name}`}
                        >
                          <option value="v2">Poster V2 (New)</option>
                          <option value="v1">Poster V1 (Classic)</option>
                        </select>
                      </div>

                      {/* Enable / Disable Access */}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleAccess(u)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                          u.isActive
                            ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200"
                            : "bg-red-50 hover:bg-red-100 text-red-700 border-red-200"
                        }`}
                      >
                        {u.isActive ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Enabled</span>
                          </>
                        ) : (
                          <>
                            <Ban className="h-3.5 w-3.5" />
                            <span>Disabled</span>
                          </>
                        )}
                      </button>

                      {/* Delete User (revealed only on long press) */}
                      {revealedDeleteUid === u.uid && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setDeleteTarget(u);
                            setRevealedDeleteUid(null);
                          }}
                          className="p-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition-colors cursor-pointer"
                          title="Delete user"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Add User Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-100 p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-teal-700">
                <UserPlus className="h-5 w-5" />
                <h3 className="font-bold text-slate-900 text-base">Add New Hospital / User</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-50 text-slate-400 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-xs font-semibold text-red-600">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Hospital / Clinic Name
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. City Care Hospital"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600"
                  required
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Login Email
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="admin@citycare.com"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600"
                  required
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-teal-600"
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Role
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as "designer" | "staff")}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="designer">Designer / Clinic</option>
                    <option value="staff">Staff</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Poster Template
                  </label>
                  <select
                    value={newLayout}
                    onChange={(e) => setNewLayout(e.target.value as "v1" | "v2")}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="v2">Poster V2 (New)</option>
                    <option value="v1">Poster V1 (Classic)</option>
                  </select>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-100 text-[11px] text-teal-800 leading-relaxed">
                New Hospital / Clinic accounts start with an empty Doctors &amp; Departments list and manage their own data independently.
              </div>

              <div className="flex gap-2.5 mt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {creating ? "Creating..." : "Create User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-100 p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-2.5 text-red-600">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="font-bold text-slate-900 text-base">Delete User?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete <strong>{deleteTarget.name}</strong> ({deleteTarget.email})? This will remove their access and any isolated clinic doctors/departments.
            </p>
            <div className="flex gap-2.5 mt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

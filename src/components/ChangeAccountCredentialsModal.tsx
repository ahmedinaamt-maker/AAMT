import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  X,
} from 'lucide-react';
import { AuthUser } from '../types';
import {
  getCurrentFirebaseAuthUser,
  updateActiveAccountProfileAndPassword,
} from '../services/firebaseAuthUserService';

interface ChangeAccountCredentialsModalProps {
  isOpen: boolean;
  user: AuthUser;
  isDarkTheme?: boolean;
  onClose: () => void;
  onSaved: (updates: {
    username: string;
    fullName?: string;
    email?: string;
    firestoreDocId?: string;
    passwordChanged: boolean;
  }) => void;
}

export const ChangeAccountCredentialsModal: React.FC<ChangeAccountCredentialsModalProps> = ({
  isOpen,
  user,
  isDarkTheme = false,
  onClose,
  onSaved,
}) => {
  const resolvedInitialEmail =
    getCurrentFirebaseAuthUser()?.email ||
    user.email ||
    (user.username?.toLowerCase().trim() === 'admin'
      ? 'admin@advanceauto.com'
      : '');

  const [username, setUsername] = useState(user.username || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [requiresReauth, setRequiresReauth] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setUsername(user.username || '');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setRequiresReauth(false);
      setErrorMsg('');
      setSuccessMsg('');
    }
  }, [isOpen, user.username]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const isManagerAccount =
    user.badge === 'MANAGER' ||
    user.role === 'Administrator' ||
    user.username?.toLowerCase().trim() === 'admin';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanUsername = username.trim();
    const cleanNewPass = newPassword.trim();
    const cleanConfirmPass = confirmPassword.trim();

    if (!cleanUsername) {
      setErrorMsg('Please enter a username.');
      return;
    }

    if (cleanNewPass || cleanConfirmPass) {
      if (cleanNewPass.length < 6) {
        setErrorMsg('New password must be at least 6 characters long.');
        return;
      }
      if (cleanNewPass !== cleanConfirmPass) {
        setErrorMsg('New password and confirmation do not match.');
        return;
      }
    }

    if (requiresReauth && cleanNewPass && !currentPassword.trim()) {
      setErrorMsg('Please enter your current password to confirm this change.');
      return;
    }

    setIsSaving(true);
    try {
      const result = await updateActiveAccountProfileAndPassword({
        docId: user.firestoreDocId,
        currentUsername: user.username,
        currentFullName: user.fullName,
        email: resolvedInitialEmail,
        role: user.role,
        badge: user.badge,
        newUsername: cleanUsername,
        newPassword: cleanNewPass || undefined,
        currentPassword: currentPassword.trim() || undefined,
      });

      if (!result.success) {
        if (result.requiresReauth) {
          setRequiresReauth(true);
        }
        setErrorMsg(result.message);
        setIsSaving(false);
        return;
      }

      setSuccessMsg(result.message);
      onSaved({
        username: result.updatedUsername,
        fullName: result.updatedFullName,
        email: result.resolvedEmail || resolvedInitialEmail,
        firestoreDocId: result.resolvedDocId,
        passwordChanged: Boolean(cleanNewPass),
      });

      window.setTimeout(() => {
        setIsSaving(false);
        onClose();
      }, 950);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save account changes. Please try again.');
      setIsSaving(false);
    }
  };

  const cardSurface = isDarkTheme
    ? 'bg-neutral-900 border-neutral-800 text-neutral-100'
    : 'bg-white border-neutral-100 text-neutral-900';

  const floatingLabelBg = isDarkTheme ? 'bg-neutral-900' : 'bg-white';

  const fieldBoxBase = isDarkTheme
    ? 'border-neutral-700 bg-neutral-900 text-neutral-100'
    : 'border-neutral-200 bg-white text-neutral-900';

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!isSaving) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-credentials-title"
    >
      <div
        className={`w-full max-w-[400px] rounded-3xl border p-6 sm:p-7 shadow-2xl relative ${cardSurface}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          aria-label="Close modal"
          className={`absolute top-4 right-4 p-1.5 rounded-full transition-colors cursor-pointer ${
            isDarkTheme
              ? 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'
              : 'text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100'
          }`}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Top User Icon Badge */}
        <div className="flex flex-col items-center text-center mb-5">
          <div className="w-11 h-11 rounded-full bg-[#1ea74d] text-white flex items-center justify-center shadow-md shadow-[#1ea74d]/25 mb-3">
            <User className="w-6 h-6 fill-white/20 stroke-[2.2]" />
          </div>
          <h2
            id="change-credentials-title"
            className="text-lg sm:text-xl font-extrabold tracking-tight"
          >
            Change Username &amp; Password
          </h2>
          <p
            className={`mt-1.5 text-xs leading-relaxed ${
              isDarkTheme ? 'text-neutral-400' : 'text-neutral-500'
            }`}
          >
            Update profile for active {isManagerAccount ? 'manager' : 'team'} account. Password
            changes sync to Firebase Auth for web &amp; app login. Email is read-only.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Email (Locked) */}
          <div className={`relative border rounded-xl px-3.5 py-3 flex items-center gap-2.5 ${fieldBoxBase}`}>
            <label
              className={`absolute -top-2.5 left-3 px-1.5 text-[11px] font-semibold text-[#1ea74d] select-none ${floatingLabelBg}`}
            >
              Email (Locked)
            </label>
            <Mail className="w-4 h-4 text-[#1ea74d] shrink-0" />
            <input
              type="email"
              value={resolvedInitialEmail || 'Not configured'}
              readOnly
              disabled
              className={`w-full text-sm font-medium bg-transparent focus:outline-none cursor-not-allowed ${
                isDarkTheme ? 'text-neutral-300' : 'text-neutral-700'
              }`}
            />
          </div>

          {/* Username */}
          <div
            className={`relative border rounded-xl px-3.5 py-3 flex items-center gap-2.5 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all ${fieldBoxBase}`}
          >
            <label
              className={`absolute -top-2.5 left-3 px-1.5 text-[11px] font-medium select-none ${floatingLabelBg} ${
                isDarkTheme ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              Username
            </label>
            <User className="w-4 h-4 text-[#1ea74d] shrink-0" />
            <input
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Enter username"
              autoComplete="username"
              className="w-full text-sm font-medium bg-transparent focus:outline-none"
            />
          </div>

          {/* Current Password (shown only when Firebase Auth requires re-authentication) */}
          {requiresReauth && (
            <div
              className={`relative border border-amber-400 rounded-xl px-3.5 py-3 flex items-center gap-2.5 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all ${fieldBoxBase}`}
            >
              <label
                className={`absolute -top-2.5 left-3 px-1.5 text-[11px] font-semibold text-amber-600 select-none ${floatingLabelBg}`}
              >
                Current Password
              </label>
              <Lock className="w-4 h-4 text-amber-500 shrink-0" />
              <input
                type={showCurrentPassword ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Enter current password"
                autoComplete="current-password"
                autoFocus
                className="w-full text-sm font-medium bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((prev) => !prev)}
                aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                className="text-neutral-400 hover:text-neutral-600 cursor-pointer shrink-0"
              >
                {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}

          {/* New Password (optional) */}
          <div
            className={`relative border rounded-xl px-3.5 py-3 flex items-center gap-2.5 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all ${fieldBoxBase}`}
          >
            <label
              className={`absolute -top-2.5 left-3 px-1.5 text-[11px] font-medium select-none ${floatingLabelBg} ${
                isDarkTheme ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              New Password (optional)
            </label>
            <input
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Leave blank to keep current password"
              autoComplete="new-password"
              className="w-full text-sm font-medium bg-transparent focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNewPassword((prev) => !prev)}
              aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
              className="text-neutral-400 hover:text-[#1ea74d] cursor-pointer shrink-0"
            >
              {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Confirm New Password */}
          <div
            className={`relative border rounded-xl px-3.5 py-3 flex items-center gap-2.5 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all ${fieldBoxBase}`}
          >
            <label
              className={`absolute -top-2.5 left-3 px-1.5 text-[11px] font-medium select-none ${floatingLabelBg} ${
                isDarkTheme ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              Confirm New Password
            </label>
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Confirm New Password"
              autoComplete="new-password"
              className="w-full text-sm font-medium bg-transparent focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}
              className="text-neutral-400 hover:text-[#1ea74d] cursor-pointer shrink-0"
            >
              {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className={`px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-full transition-colors cursor-pointer ${
                isDarkTheme
                  ? 'text-neutral-300 hover:bg-neutral-800'
                  : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 bg-[#1ea74d] hover:bg-[#188a3f] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-full shadow-md shadow-[#1ea74d]/25 transition-all cursor-pointer flex items-center gap-2"
            >
              {isSaving && (
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

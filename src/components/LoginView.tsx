import React, { useState } from 'react';
import { 
  ArrowLeft, 
  Check, 
  AlertCircle, 
  HelpCircle, 
  X, 
  CheckCircle2 
} from 'lucide-react';
import { 
  checkFirestoreUserAuthorization, 
  signInWithFirebaseAuth, 
  sendFirebaseAuthPasswordReset 
} from '../services/firebaseAuthUserService';
import { AuthUser } from '../types';

interface LoginViewProps {
  onLoginSuccess: (user: AuthUser) => void;
  onBackToHome: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  onBackToHome,
}) => {
  // Start credentials completely empty (no prefill)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!username.trim()) {
      setErrorMessage('Please enter your Administrator Email or Username.');
      return;
    }

    if (!password.trim()) {
      setErrorMessage('Please enter your Access Password.');
      return;
    }

    setIsLoading(true);

    try {
      const input = username.trim();
      let emailToAuth = input;

      // 1. Resolve email address for Firebase Authentication
      const candidateEmails: string[] = [];
      if (emailToAuth.includes('@')) {
        candidateEmails.push(emailToAuth);
      } else {
        const lower = emailToAuth.toLowerCase();
        if (lower === 'admin') {
          candidateEmails.push('admin@advanceauto.com');
        } else if (lower === 'ahmed' || lower.includes('ahmed')) {
          candidateEmails.push('ahmedraza.swift@gmail.com', 'ahmedinaamt@gmail.com');
        } else if (lower === 'tv_display' || lower.includes('tv')) {
          candidateEmails.push('tv-display@advanceauto.com');
        } else {
          candidateEmails.push(`${lower}@advanceauto.com`);
        }
      }

      // 2. Authenticate directly with Firebase Authentication
      // This ensures request.auth != null for all subsequent Firestore operations
      let authSuccess = false;
      let lastAuthErr: any = null;

      for (const attemptEmail of candidateEmails) {
        try {
          await signInWithFirebaseAuth(attemptEmail, password.trim());
          emailToAuth = attemptEmail;
          authSuccess = true;
          break;
        } catch (err: any) {
          lastAuthErr = err;
          // If wrong password, no need to retry other usernames unless user-not-found
          if (err.code !== 'auth/user-not-found' && err.code !== 'auth/invalid-credential') {
            break;
          }
        }
      }

      if (!authSuccess) {
        console.error('Firebase Auth login error:', lastAuthErr);
        setIsLoading(false);

        if (lastAuthErr?.code === 'auth/wrong-password' || lastAuthErr?.code === 'auth/invalid-credential') {
          setErrorMessage('Invalid password. Please check your credentials and try again.');
        } else if (lastAuthErr?.code === 'auth/user-not-found') {
          setErrorMessage(`No Firebase Authentication account found for "${username.trim()}".`);
        } else if (lastAuthErr?.code === 'auth/too-many-requests') {
          setErrorMessage('Access temporarily blocked due to multiple failed login attempts. Try again later.');
        } else if (lastAuthErr?.code === 'auth/invalid-email') {
          setErrorMessage('Please enter a valid email address.');
        } else {
          setErrorMessage(`Authentication failed: ${lastAuthErr?.message || 'Invalid access credentials'}`);
        }
        return;
      }

      // 3. Now that client is authenticated with Firebase Auth, load live user document & permissions from Firestore
      let verifiedUser: any = null;
      try {
        let authCheck = await checkFirestoreUserAuthorization(input);
        if (!authCheck.authorized || !authCheck.user) {
          authCheck = await checkFirestoreUserAuthorization(emailToAuth);
        }
        if (!authCheck.authorized || !authCheck.user) {
          if (input.toLowerCase().includes('ahmed') || emailToAuth.toLowerCase().includes('ahmed')) {
            authCheck = await checkFirestoreUserAuthorization('ahmed');
          }
        }
        if (authCheck.authorized && authCheck.user) {
          verifiedUser = authCheck.user;
        } else if (authCheck.reason) {
          // If revoked by administrator
          if (authCheck.user?.status === 'Revoked') {
            setIsLoading(false);
            setErrorMessage(authCheck.reason);
            return;
          }
        }
      } catch (freshErr) {
        console.warn('Post-auth Firestore sync notice:', freshErr);
      }

      const isAdminAccount = 
        (verifiedUser?.username || input).toLowerCase().trim() === 'admin' ||
        emailToAuth.toLowerCase().trim() === 'admin@advanceauto.com';

      const authUser: AuthUser = {
        username: verifiedUser?.username || input,
        firestoreDocId: verifiedUser?.id || (input.toLowerCase().includes('ahmed') ? 'ahmed' : input),
        fullName: verifiedUser?.displayName || verifiedUser?.name || verifiedUser?.username || (isAdminAccount ? 'Executive Workshop Director' : 'Team Member'),
        role: (verifiedUser?.role as any) || (isAdminAccount ? 'Administrator' : 'Service Advisor'),
        rememberMe: rememberPassword,
        badge: verifiedUser?.badge || (isAdminAccount ? 'MANAGER' : 'STAFF'),
        email: verifiedUser?.email || emailToAuth,
        modules: verifiedUser?.modules,
      };

      if (rememberPassword) {
        localStorage.setItem('aat_remember_user', JSON.stringify({ username: input }));
      } else {
        localStorage.removeItem('aat_remember_user');
      }

      // Persist active session with permissions
      localStorage.setItem('aat_current_auth_user', JSON.stringify(authUser));

      setIsLoading(false);
      onLoginSuccess(authUser);
    } catch (err: any) {
      setIsLoading(false);
      setErrorMessage(`Authentication error: ${err.message || 'Unable to connect to authorization service'}`);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) return;
    try {
      await sendFirebaseAuthPasswordReset(forgotEmail.trim());
    } catch (err) {
      console.warn('Firebase Auth reset error:', err);
    }
    setForgotSent(true);
    setTimeout(() => {
      setShowForgotModal(false);
      setForgotSent(false);
      setForgotEmail('');
    }, 2500);
  };


  return (
    <div className="min-h-screen bg-transparent text-neutral-900 flex flex-col justify-between selection:bg-[#1ea74d] selection:text-white relative z-10">
      <main className="w-full max-w-md mx-auto px-6 py-6 sm:py-10 flex-1 flex flex-col justify-between">
        <div>
          {/* Top Back Navigation (Exact match: Arrow + "Back to Selection") */}
          <div className="mb-8">
            <button
              onClick={onBackToHome}
              className="inline-flex items-center gap-2.5 text-sm sm:text-base font-bold text-neutral-900 hover:text-[#1ea74d] transition-colors cursor-pointer py-1"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
              <span>Back to Selection</span>
            </button>
          </div>

          {/* Heading & Subheading (Exact match from screenshot) */}
          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1ea74d] tracking-tight mb-1.5 leading-snug">
              Management Portal Access
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500">
              Provide authorized administrator credentials.
            </p>
          </div>

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Field 1: Administrator Username with floating border label */}
            <div className="relative border border-neutral-300 rounded-lg px-3.5 py-3 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all bg-white">
              <label className="absolute -top-2.5 left-3 px-1.5 bg-white text-[11px] font-medium text-neutral-500 select-none">
                Administrator Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full text-sm font-bold text-neutral-900 bg-transparent focus:outline-none"
                autoComplete="username"
              />
            </div>

            {/* Field 2: Access Password with floating border label and SHOW / HIDE button */}
            <div className="relative border border-neutral-300 rounded-lg px-3.5 py-3 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all bg-white flex items-center justify-between">
              <label className="absolute -top-2.5 left-3 px-1.5 bg-white text-[11px] font-medium text-neutral-500 select-none">
                Access Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={`w-full text-sm font-bold text-neutral-900 bg-transparent focus:outline-none ${
                  !showPassword ? 'tracking-widest' : ''
                }`}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-[11px] font-bold text-[#1ea74d] hover:text-[#188a3f] uppercase tracking-wider shrink-0 ml-2 cursor-pointer select-none"
              >
                {showPassword ? 'HIDE' : 'SHOW'}
              </button>
            </div>

            {/* Checkbox & Forgot Password Row */}
            <div className="flex items-center justify-between pt-2">
              {/* Remember Password Checkbox */}
              <label
                onClick={() => setRememberPassword(!rememberPassword)}
                className="flex items-center gap-2.5 cursor-pointer select-none"
              >
                <div
                  className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors ${
                    rememberPassword
                      ? 'bg-[#1ea74d] text-white'
                      : 'border-2 border-neutral-300 bg-white'
                  }`}
                >
                  {rememberPassword && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </div>
                <span className="text-xs sm:text-sm font-bold text-neutral-900">
                  Remember Password
                </span>
              </label>

              {/* Forgot password? Link */}
              <button
                type="button"
                onClick={() => setShowForgotModal(true)}
                className="text-xs sm:text-sm font-semibold text-[#1ea74d] hover:text-[#188a3f] transition-colors cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            {/* Login Button (Full width solid vibrant green) */}
            <div className="pt-6">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-4 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.99] disabled:bg-neutral-300 text-white font-bold text-sm sm:text-base tracking-wider uppercase rounded-xl transition-all shadow-md shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>AUTHENTICATING...</span>
                  </>
                ) : (
                  <span>LOGIN</span>
                )}
              </button>
            </div>
          </form>
        </div>

        <div className="py-4 text-center">
          <p className="text-[11px] text-neutral-400">
            Advance Auto Motor Trading &middot; Central Terminal
          </p>
        </div>
      </main>

      {/* Forgot Password Dialog */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl relative border border-neutral-100">
            <button
              onClick={() => setShowForgotModal(false)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 mb-3 text-[#1ea74d]">
              <HelpCircle className="w-5 h-5" />
              <h3 className="text-base font-bold text-neutral-900">Reset Password</h3>
            </div>

            {forgotSent ? (
              <div className="text-center py-4">
                <CheckCircle2 className="w-10 h-10 text-[#1ea74d] mx-auto mb-2" />
                <p className="text-sm font-bold text-neutral-900">Reset Link Sent</p>
                <p className="text-xs text-neutral-500 mt-1">
                  A password recovery link has been dispatched to your email.
                </p>
              </div>
            ) : (
              <form onSubmit={handleForgotPasswordSubmit} className="space-y-3">
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Enter your Administrator email to receive password recovery instructions.
                </p>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="admin@advanceauto.com"
                  className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-300 rounded-xl text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d]"
                />
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#1ea74d] hover:bg-[#188a3f] text-white text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Send Reset Link
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

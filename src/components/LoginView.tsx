import React, { useState, useRef } from 'react';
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
  sendFirebaseAuthPasswordReset,
  resolveLoginContext,
  tryProvisionLegacyFirestoreUserInAuth,
  isValidEmailFormat,
  recordUserDirectoryMapping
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
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [rememberPassword, setRememberPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotError, setForgotError] = useState('');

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
      const enteredPassword = password.trim();
      let emailToAuth = input;

      // 1. Resolve Access Control user & all valid candidate Firebase Auth emails
      const resolution = await resolveLoginContext(input);
      if (resolution.matchedUser?.status === 'Revoked') {
        setIsLoading(false);
        setErrorMessage(`User "${resolution.matchedUser.username || input}" authorization has been REVOKED by workshop administrator.`);
        return;
      }

      const candidateEmails = resolution.candidateEmails;
      if (candidateEmails.length === 0) {
        setIsLoading(false);
        setErrorMessage('Please enter a valid username or email address.');
        return;
      }

      // 2. Authenticate directly with Firebase Authentication
      // This ensures request.auth != null for all subsequent Firestore operations
      let authSuccess = false;
      let lastAuthErr: any = null;

      for (const attemptEmail of candidateEmails) {
        try {
          await signInWithFirebaseAuth(attemptEmail, enteredPassword);
          emailToAuth = attemptEmail;
          authSuccess = true;
          break;
        } catch (err: any) {
          lastAuthErr = err;
          // If wrong password/account not matched, try remaining candidate email aliases if any
          if (err?.code !== 'auth/user-not-found' && err?.code !== 'auth/invalid-credential') {
            break;
          }
        }
      }

      // 3. One-time safe migration if user exists in Access Control with a legacy Firestore/RTDB credential
      // and does not yet have a Firebase Authentication account provisioned
      let migrationErrCode: string | undefined;
      if (
        !authSuccess &&
        (lastAuthErr?.code === 'auth/invalid-credential' || lastAuthErr?.code === 'auth/user-not-found')
      ) {
        const migrationRes = await tryProvisionLegacyFirestoreUserInAuth(
          resolution.matchedUser,
          resolution.matchedRawDoc,
          candidateEmails,
          enteredPassword
        );
        if (migrationRes.user) {
          emailToAuth = migrationRes.user.email || candidateEmails[0];
          authSuccess = true;
        } else {
          migrationErrCode = migrationRes.errorCode;
        }
      }

      if (!authSuccess) {
        setIsLoading(false);

        const resolvedKnownEmail =
          resolution.matchedUser?.email && isValidEmailFormat(resolution.matchedUser.email)
            ? resolution.matchedUser.email
            : candidateEmails.find(
                (c) =>
                  !c.endsWith('@advanceauto.com') &&
                  !c.endsWith('@advancedauto.com') &&
                  !c.endsWith('@aamt.com')
              ) || '';

        if (resolvedKnownEmail && !forgotEmail) {
          setForgotEmail(resolvedKnownEmail);
        }

        if (migrationErrCode === 'auth/weak-password') {
          setErrorMessage(
            'Your password is under 6 characters, which is below Firebase Authentication minimum length. Ask an administrator in Access Control to update your password or set one via email.'
          );
        } else if (lastAuthErr?.code === 'auth/wrong-password' || lastAuthErr?.code === 'auth/invalid-credential') {
          if (resolution.matchedUser) {
            const acctEmail = resolution.matchedUser.email || resolvedKnownEmail;
            setErrorMessage(
              acctEmail
                ? `Invalid password for "${resolution.matchedUser.username}" (${acctEmail}). Verify your password or click "Forgot password?" to set or reset it.`
                : `Invalid password for "${resolution.matchedUser.username}". Verify your password or click "Forgot password?".`
            );
          } else if (!input.includes('@')) {
            setErrorMessage(
              'Invalid username or password. If your account uses a personal or custom email address, try signing in with your full email address.'
            );
          } else {
            setErrorMessage('Invalid email/username or password. Please check your credentials and try again.');
          }
        } else if (lastAuthErr?.code === 'auth/user-not-found') {
          setErrorMessage(`No Firebase Authentication account found for "${input}".`);
        } else if (lastAuthErr?.code === 'auth/too-many-requests') {
          setErrorMessage('Access temporarily blocked due to multiple failed login attempts. Try again later.');
        } else if (lastAuthErr?.code === 'auth/invalid-email') {
          setErrorMessage('Please enter a valid email address or registered username.');
        } else if (lastAuthErr?.code === 'auth/unauthorized-domain') {
          setErrorMessage(
            `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it in Firebase Console → Authentication → Settings → Authorized domains.`
          );
        } else if (lastAuthErr?.code === 'auth/operation-not-allowed') {
          setErrorMessage(
            'Email/Password sign-in is disabled in Firebase Console → Authentication → Sign-in method.'
          );
        } else if (lastAuthErr?.code === 'auth/network-request-failed') {
          setErrorMessage(
            'Network error connecting to Firebase Authentication. Check your internet connection and try again.'
          );
        } else {
          setErrorMessage(`Authentication failed: ${lastAuthErr?.message || 'Invalid access credentials'}`);
        }
        return;
      }

      // 4. Now that client is authenticated with Firebase Auth, load live user document & permissions from Firestore
      let verifiedUser: any = resolution.matchedUser;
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

      const effectiveEmail = (isValidEmailFormat(emailToAuth) ? emailToAuth : verifiedUser?.email || '').toLowerCase().trim();
      const emailPrefix = effectiveEmail.includes('@') ? effectiveEmail.split('@')[0] : '';
      const resolvedUsername = verifiedUser?.username || (input.includes('@') ? emailPrefix || input : input);

      recordUserDirectoryMapping({
        id: verifiedUser?.id || '',
        username: resolvedUsername,
        name: verifiedUser?.name || emailPrefix,
        displayName: verifiedUser?.displayName || '',
        emailPrefix,
        email: effectiveEmail,
        status: verifiedUser?.status || 'Active',
      });

      const isAdminAccount = 
        resolvedUsername.toLowerCase().trim() === 'admin' ||
        effectiveEmail === 'admin@advanceauto.com';

      const authUser: AuthUser = {
        username: resolvedUsername,
        firestoreDocId: verifiedUser?.id || (input.toLowerCase().includes('ahmed') ? 'ahmed' : input),
        fullName: verifiedUser?.displayName || verifiedUser?.name || verifiedUser?.username || (isAdminAccount ? 'Executive Workshop Director' : 'Team Member'),
        role: (verifiedUser?.role as any) || (isAdminAccount ? 'Administrator' : 'Service Advisor'),
        rememberMe: rememberPassword,
        badge: verifiedUser?.badge || (isAdminAccount ? 'MANAGER' : 'STAFF'),
        email: effectiveEmail,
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
    setForgotError('');
    const targetInput = forgotEmail.trim();
    if (!targetInput) return;

    let targetEmail = targetInput;
    if (!targetInput.includes('@')) {
      const ctx = await resolveLoginContext(targetInput);
      const resolved =
        (ctx.matchedUser?.email && isValidEmailFormat(ctx.matchedUser.email) ? ctx.matchedUser.email : '') ||
        ctx.candidateEmails[0];
      if (resolved) {
        targetEmail = resolved;
      }
    }

    if (!isValidEmailFormat(targetEmail)) {
      setForgotError('Enter a valid email address or recognized Access Control username.');
      return;
    }

    try {
      await sendFirebaseAuthPasswordReset(targetEmail);
      setForgotSent(true);
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotSent(false);
        setForgotEmail('');
        setForgotError('');
      }, 2500);
    } catch (err: any) {
      if (err?.code === 'auth/unauthorized-domain') {
        setForgotError(
          `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (err?.code === 'auth/network-request-failed') {
        setForgotError('Network error while sending reset email. Check your connection and try again.');
      } else {
        setForgotError(err?.message || 'Unable to send password reset email. Check the address and try again.');
      }
    }
  };


  return (
    <div className="min-h-screen bg-transparent text-neutral-900 flex flex-col items-center justify-center px-4 sm:px-6 py-6 sm:py-8 selection:bg-[#1ea74d] selection:text-white relative z-10 pb-safe">
      <main className="w-full max-w-md mx-auto flex flex-col justify-center">
        <div className="bg-white/90 sm:bg-transparent backdrop-blur-xs sm:backdrop-blur-none border border-neutral-200/80 sm:border-0 rounded-3xl sm:rounded-none p-5 sm:p-0 shadow-lg shadow-neutral-900/5 sm:shadow-none">
          {/* Top Back Navigation (Exact match: Arrow + "Back to Selection") */}
          <div className="mb-6 sm:mb-8">
            <button
              onClick={onBackToHome}
              className="inline-flex items-center gap-2.5 text-sm sm:text-base font-bold text-neutral-900 hover:text-[#1ea74d] transition-colors cursor-pointer py-2 sm:py-1 -ml-1 px-1 rounded-xl min-h-[44px] sm:min-h-0"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
              <span>Back to Selection</span>
            </button>
          </div>

          {/* Heading & Subheading (Exact match from screenshot) */}
          <div className="mb-6 sm:mb-8">
            <h1 className="text-[22px] sm:text-3xl font-extrabold text-[#1ea74d] tracking-tight mb-1.5 leading-snug">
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
            <div className="relative border border-neutral-300 rounded-xl sm:rounded-lg px-3.5 py-3 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all bg-white">
              <label className="absolute -top-2.5 left-3 px-1.5 bg-white text-[11px] font-medium text-neutral-500 select-none">
                Administrator Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    passwordInputRef.current?.focus();
                  }
                }}
                enterKeyHint="next"
                placeholder="Enter username or email"
                className="w-full text-base sm:text-sm font-bold text-neutral-900 placeholder:font-normal placeholder:text-neutral-400 bg-transparent focus:outline-none"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            {/* Field 2: Access Password with floating border label and SHOW / HIDE button */}
            <div className="relative border border-neutral-300 rounded-xl sm:rounded-lg px-3.5 py-3 focus-within:border-[#1ea74d] focus-within:ring-1 focus-within:ring-[#1ea74d] transition-all bg-white flex items-center justify-between">
              <label className="absolute -top-2.5 left-3 px-1.5 bg-white text-[11px] font-medium text-neutral-500 select-none">
                Access Password
              </label>
              <input
                ref={passwordInputRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                enterKeyHint="go"
                placeholder="••••••••"
                className={`w-full text-base sm:text-sm font-bold text-neutral-900 bg-transparent focus:outline-none ${
                  !showPassword ? 'tracking-widest' : ''
                }`}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-[11px] font-bold text-[#1ea74d] hover:text-[#188a3f] uppercase tracking-wider shrink-0 ml-2 px-1.5 py-1 sm:p-0 cursor-pointer select-none"
              >
                {showPassword ? 'HIDE' : 'SHOW'}
              </button>
            </div>

            {/* Checkbox & Forgot Password Row */}
            <div className="flex items-center justify-between pt-1 sm:pt-2 gap-2">
              {/* Remember Password Checkbox */}
              <label
                onClick={() => setRememberPassword(!rememberPassword)}
                className="flex items-center gap-2.5 cursor-pointer select-none py-1 sm:py-0"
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
                className="text-xs sm:text-sm font-semibold text-[#1ea74d] hover:text-[#188a3f] transition-colors cursor-pointer py-1 sm:py-0"
              >
                Forgot password?
              </button>
            </div>

            {/* Login Button (Full width solid vibrant green) */}
            <div className="pt-4 sm:pt-6">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[52px] sm:min-h-0 py-3.5 sm:py-4 bg-[#1ea74d] hover:bg-[#188a3f] active:scale-[0.98] disabled:bg-neutral-300 text-white font-bold text-sm sm:text-base tracking-wider uppercase rounded-2xl sm:rounded-xl transition-all shadow-md shadow-[#1ea74d]/25 sm:shadow-[#1ea74d]/20 cursor-pointer flex items-center justify-center gap-2"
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

        <div className="pt-6 sm:pt-8 pb-2 text-center">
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
                  Enter your Administrator email or username to receive password recovery instructions.
                </p>
                {forgotError && (
                  <p className="text-[11px] text-rose-600 font-medium">{forgotError}</p>
                )}
                <input
                  type="text"
                  required
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (forgotError) setForgotError('');
                  }}
                  placeholder="Enter username or email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-300 rounded-xl text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-[#1ea74d]"
                />
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotModal(false);
                      setForgotError('');
                    }}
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

import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, Coffee, AlertCircle } from 'lucide-react';
import useAuthStore from '../store/authStore';
import toast from 'react-hot-toast';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [showPass, setShowPass] = useState(false);
  const { login, isLoading, isAuthenticated, user } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';

  useEffect(() => {
    document.title = 'Login — Dood Cafe';
    if (isAuthenticated && user) {
      if (user.role === 'staff') {
        const staffTarget =
          redirect && redirect !== '/' && !redirect.startsWith('/admin') ? redirect : '/menu';
        navigate(staffTarget, { replace: true });
      } else if (redirect && redirect !== '/') {
        navigate(redirect, { replace: true });
      } else if (user.role === 'admin' || user.role === 'manager') {
        navigate('/admin', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    }
  }, [isAuthenticated, user, redirect, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const newErrors = {};

    if (!email.trim()) {
      newErrors.email = 'Email or username is required';
    } else if (email.length > 100) {
      newErrors.email = 'Login ID cannot exceed 100 characters';
    }

    if (!password) {
      newErrors.password = 'Password is required';
    } else if (password.length > 128) {
      newErrors.password = 'Password cannot exceed 128 characters';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    try {
      const res = await login(email.trim(), password);
      toast.success('Welcome back! ☕');
      const loggedUser = res?.data?.user || res?.user;
      if (loggedUser?.role === 'staff') {
        const staffTarget =
          redirect && redirect !== '/' && !redirect.startsWith('/admin') ? redirect : '/menu';
        navigate(staffTarget, { replace: true });
      } else if (redirect && redirect !== '/') {
        navigate(redirect, { replace: true });
      } else if (loggedUser?.role === 'admin' || loggedUser?.role === 'manager') {
        navigate('/admin', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Login failed. Please try again.');
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        {/* Header */}
        <div className="auth-header">
          <div className="auth-logo">
            <Coffee size={28} />
          </div>
          <h1 className="auth-title">Welcome Back</h1>
          <p className="auth-sub">Sign in to your Dood Cafe account</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form" id="login-form" noValidate>
          <div className="form-group">
            <label htmlFor="login-email" className="form-label">
              <Mail size={14} /> Username or Email
            </label>
            <input
              id="login-email"
              type="text"
              className={`form-input ${errors.email ? 'form-input-error' : ''}`}
              placeholder="username or you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
              }}
              required
              maxLength={100}
              autoComplete="username"
            />
            {errors.email && (
              <span className="form-field-error" style={{ color: '#ef4444', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                <AlertCircle size={13} /> {errors.email}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="login-password" className="form-label">
              <Lock size={14} /> Password
            </label>
            <div className="password-wrapper">
              <input
                id="login-password"
                type={showPass ? 'text' : 'password'}
                className={`form-input ${errors.password ? 'form-input-error' : ''}`}
                placeholder="••••••••"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                }}
                required
                maxLength={128}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPass(!showPass)}
                aria-label="Toggle password visibility"
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {errors.password && (
              <span className="form-field-error" style={{ color: '#ef4444', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                <AlertCircle size={13} /> {errors.password}
              </span>
            )}
          </div>

          <button
            type="submit"
            id="login-submit-btn"
            className="btn btn-primary btn-full"
            disabled={isLoading}
          >
            {isLoading ? <span className="loading-spinner" /> : 'Sign In'}
          </button>
        </form>

        <p className="auth-footer">
          Don't have an account?{' '}
          <Link to="/register" className="auth-link">Create one</Link>
        </p>
      </div>
    </main>
  );
}

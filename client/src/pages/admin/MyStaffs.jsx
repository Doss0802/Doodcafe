import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  UserPlus,
  Trash2,
  Phone,
  UserCheck,
  Calendar,
  Hash,
  Lock,
  ArrowLeft,
  RefreshCw,
} from 'lucide-react';
import axiosInstance from '../../api/axiosInstance';
import AdminNavTabs from '../../components/AdminNavTabs';
import toast from 'react-hot-toast';

const EMPTY_FORM = {
  name: '',
  staffNumber: '',
  phone: '',
  dob: '',
  username: '',
  password: '',
};

function formatDob(dobStr) {
  if (!dobStr) return '—';
  try {
    const [y, m, d] = String(dobStr).slice(0, 10).split('-');
    if (!y || !m || !d) return dobStr;
    return `${d}-${m}-${y}`;
  } catch (_) {
    return dobStr;
  }
}

export default function MyStaffs() {
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const fetchStaffs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get('/admin/staff');
      setStaffList(res.data?.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load staff directory');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'My Staffs — Admin · Dood Cafe';
    fetchStaffs();
  }, [fetchStaffs]);

  const setField = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
    if (formError) setFormError('');
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!form.name.trim()) {
      setFormError('Staff name is required.');
      return;
    }
    if (!form.username.trim()) {
      setFormError('Staff username is required.');
      return;
    }
    if (!form.password || form.password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        staffNumber: form.staffNumber.trim() || null,
        phone: form.phone.trim() || null,
        dob: form.dob || null,
        username: form.username.trim().toLowerCase(),
        password: form.password,
      };
      const res = await axiosInstance.post('/admin/staff', payload);
      const created = res.data?.data;
      if (created) {
        setStaffList((prev) => [created, ...prev]);
      }
      setForm(EMPTY_FORM);
      toast.success(res.data?.message || 'Staff account created!');
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0] ||
        err.response?.data?.message ||
        'Could not create staff account';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setDeletingId(target.id);
    try {
      await axiosInstance.delete(`/admin/staff/${target.id}`);
      setStaffList((prev) => prev.filter((s) => s.id !== target.id));
      toast.success(`Removed "${target.name}" from staff`);
      setConfirmDelete(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete staff member');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <main className="min-h-screen bg-[#FDF8F2] py-6 sm:py-8">
      <div className="container max-w-6xl mx-auto px-4 space-y-6">
        <AdminNavTabs active="staffs" />

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <Link
              to="/profile"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E5849] hover:text-[#2C1E16] mb-1.5 transition"
            >
              <ArrowLeft size={14} /> Back to Profile
            </Link>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-[#F5EFE8] border border-[#E8DDD0] text-[#2C1E16] flex items-center justify-center">
                <Users size={20} />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-[#2C1E16] m-0">My Staffs</h1>
                <p className="text-xs text-[#6E5849] m-0">
                  Create and manage separate cafe staff login accounts
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchStaffs}
            disabled={loading}
            className="clay-btn clay-light min-h-[42px] px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 text-[#2C1E16] border border-[#E8DDD0] self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Create Staff Form */}
        <section className="bg-white border border-[#E8DDD0] rounded-3xl p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-2 pb-4 mb-5 border-b border-[#F0E8DE]">
            <UserPlus size={18} className="text-amber-600" />
            <h2 className="text-base sm:text-lg font-extrabold text-[#2C1E16] m-0">
              Add New Staff Member
            </h2>
          </div>

          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                Staff Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Arun Kumar"
                maxLength={50}
                value={form.name}
                onChange={setField('name')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                <Hash size={11} className="inline mr-1" />
                Staff Number
              </label>
              <input
                type="text"
                placeholder="e.g. STF-01"
                maxLength={50}
                value={form.staffNumber}
                onChange={setField('staffNumber')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                <Phone size={11} className="inline mr-1" />
                Staff Contact (Phone)
              </label>
              <input
                type="tel"
                placeholder="e.g. 9876543210"
                maxLength={15}
                value={form.phone}
                onChange={setField('phone')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                <Calendar size={11} className="inline mr-1" />
                Date of Birth
              </label>
              <input
                type="date"
                value={form.dob}
                onChange={setField('dob')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                <UserCheck size={11} className="inline mr-1" />
                Staff Username <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. arun_staff"
                maxLength={50}
                value={form.username}
                onChange={setField('username')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                <Lock size={11} className="inline mr-1" />
                Password <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                placeholder="Min 6 characters"
                minLength={6}
                value={form.password}
                onChange={setField('password')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8DDD0] bg-[#FAF6F0] text-sm text-[#2C1E16] focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              />
            </div>

            {formError && (
              <div className="sm:col-span-2 lg:col-span-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {formError}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="clay-btn clay-gold min-h-[44px] px-6 py-2.5 font-extrabold text-sm text-[#2C1E16] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <UserPlus size={16} />
                <span>{submitting ? 'Creating Staff…' : 'Create Staff Account'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Staff Directory */}
        <section className="bg-white border border-[#E8DDD0] rounded-3xl p-5 sm:p-6 shadow-xs">
          <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-[#F0E8DE]">
            <h2 className="text-base sm:text-lg font-extrabold text-[#2C1E16] m-0">
              Staff Directory ({staffList.length})
            </h2>
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-[#6E5849]">Loading staff accounts…</div>
          ) : staffList.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#6E5849]">
              No staff accounts created yet. Add one above so staff can log in at /login.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#E8DDD0] text-[11px] uppercase tracking-wider text-[#6E5849]">
                      <th className="py-3 pr-4 font-bold">Name</th>
                      <th className="py-3 px-4 font-bold">Staff No.</th>
                      <th className="py-3 px-4 font-bold">Contact</th>
                      <th className="py-3 px-4 font-bold">DOB</th>
                      <th className="py-3 px-4 font-bold">Username</th>
                      <th className="py-3 pl-4 font-bold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5EFE8]">
                    {staffList.map((s) => (
                      <tr key={s.id} className="hover:bg-[#FDF8F2]/60">
                        <td className="py-3.5 pr-4 font-bold text-[#2C1E16]">{s.name}</td>
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#5C4033]">
                          {s.staffNumber || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-[#2C1E16]">{s.phone || '—'}</td>
                        <td className="py-3.5 px-4 text-[#6E5849] text-xs">{formatDob(s.dob)}</td>
                        <td className="py-3.5 px-4 font-semibold text-[#2C1E16]">{s.username || s.email || '—'}</td>
                        <td className="py-3.5 pl-4 text-right">
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(s)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition cursor-pointer"
                          >
                            <Trash2 size={13} />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {staffList.map((s) => (
                  <div
                    key={s.id}
                    className="p-4 rounded-2xl bg-[#FAF6F0] border border-[#E8DDD0] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-[#2C1E16] text-base m-0">{s.name}</p>
                        {s.staffNumber && (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-white border border-[#E8DDD0] text-[#5C4033]">
                            {s.staffNumber}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(s)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition cursor-pointer shrink-0"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    </div>
                    <div className="text-xs text-[#6E5849] space-y-1 pt-1">
                      <div><strong>Username:</strong> {s.username || s.email || '—'}</div>
                      <div><strong>Contact:</strong> {s.phone || '—'}</div>
                      <div><strong>DOB:</strong> {formatDob(s.dob)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E8DDD0] rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4">
            <h3 className="text-base font-extrabold text-[#2C1E16] m-0">Delete Staff Account?</h3>
            <p className="text-xs text-[#6E5849] m-0 leading-relaxed">
              Remove <strong>{confirmDelete.name}</strong> ({confirmDelete.email})? They will no longer be able to log in to Staff Orders.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={Boolean(deletingId)}
                className="clay-btn clay-light px-4 py-2 min-h-[40px] text-xs font-bold text-[#2C1E16] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={Boolean(deletingId)}
                className="clay-btn clay-danger px-4 py-2 min-h-[40px] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingId ? 'Deleting…' : 'Delete Staff'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

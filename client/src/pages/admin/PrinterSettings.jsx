import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Printer,
  Bluetooth,
  RefreshCw,
  PlugZap,
  Trash2,
  ChefHat,
  Receipt,
  ArrowLeft,
  Info,
  CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import AdminNavTabs from '../../components/AdminNavTabs';
import useAuthStore from '../../store/authStore';
import { getPrinterSettings, savePrinterSettings } from '../../config/billConfig';
import {
  isWebBluetoothSupported,
  getActiveBleStatus,
  scanAndConnectBlePrinter,
  reconnectBlePrinter,
  disconnectBlePrinter,
} from '../../utils/bluetoothPrinter';
import { printBillOrder, printKotOrder } from '../../utils/printBill';

const SAMPLE_INVOICE_ORDER = {
  id: 'sample-inv-1001',
  orderNumber: 1001,
  billNumber: 'ORD-1001',
  orderType: 'dine-in',
  tableNumber: '1',
  customerName: 'Walk-in Guest',
  customerPhone: '9876543210',
  paymentMode: 'cash',
  paymentStatus: 'paid',
  subtotal: 280.0,
  taxAmount: 14.0,
  taxRate: 5,
  totalAmount: 294.0,
  createdAt: new Date().toISOString(),
  items: [
    { name: 'French Fries', quantity: 1, price: 99, total: 99 },
    { name: 'Crispy Chicken Burger', quantity: 1, price: 181, total: 181 },
  ],
};

const SAMPLE_KOT_ORDER = {
  id: 'sample-kot-1001',
  orderNumber: 1001,
  billNumber: 'ORD-1001',
  orderType: 'dine-in',
  tableNumber: '1',
  specialInstructions: 'Less spicy, extra crispy fries',
  kotCount: 1,
  createdAt: new Date().toISOString(),
  items: [
    { name: 'Korean Chicken Loaded Fries', quantity: 1, price: 229 },
    { name: 'Classic Veg Burger', quantity: 2, price: 149 },
  ],
};

export default function PrinterSettings() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = ['admin', 'manager'].includes(user?.role);
  const bleSupported = isWebBluetoothSupported();

  const [settings, setSettings] = useState(() => getPrinterSettings());
  const [bleStatus, setBleStatus] = useState(() => ({
    invoice: getActiveBleStatus('invoice'),
    kot: getActiveBleStatus('kot'),
  }));
  const [busySlot, setBusySlot] = useState(null);

  const syncBleStatus = useCallback(() => {
    setBleStatus({
      invoice: getActiveBleStatus('invoice'),
      kot: getActiveBleStatus('kot'),
    });
  }, []);

  useEffect(() => {
    document.title = 'Printer Settings — Dood Cafe';
    reconnectBlePrinter('invoice').then(syncBleStatus);
    reconnectBlePrinter('kot').then(syncBleStatus);
  }, [syncBleStatus]);

  const updateSettings = (partial) => {
    const next = savePrinterSettings(partial);
    setSettings(next);
  };

  const handleModeChange = (slot, mode) => {
    const key = slot === 'kot' ? 'kotPrinter' : 'invoicePrinter';
    updateSettings({
      [key]: { ...settings[key], mode },
    });
  };

  const handleScanPrinter = async (slot) => {
    if (!bleSupported) {
      toast.error('Web Bluetooth is not supported on this browser. Using System / OS Print.');
      return;
    }
    setBusySlot(slot);
    try {
      const info = await scanAndConnectBlePrinter(slot);
      setSettings(getPrinterSettings());
      syncBleStatus();
      toast.success(`Connected ${slot === 'kot' ? 'KOT' : 'Invoice'} printer: ${info.name}`);
    } catch (err) {
      if (err?.name !== 'NotFoundError') {
        toast.error(err?.message || 'Could not pair Bluetooth printer');
      }
    } finally {
      setBusySlot(null);
    }
  };

  const handleReconnect = async (slot) => {
    setBusySlot(slot);
    try {
      const ok = await reconnectBlePrinter(slot);
      syncBleStatus();
      if (ok) {
        toast.success('Bluetooth printer reconnected!');
      } else {
        toast.error('Printer not in range or needs Select Printer');
      }
    } finally {
      setBusySlot(null);
    }
  };

  const handleRemovePrinter = (slot) => {
    disconnectBlePrinter(slot);
    const key = slot === 'kot' ? 'kotPrinter' : 'invoicePrinter';
    updateSettings({
      [key]: { mode: 'system', name: '', deviceId: '' },
    });
    syncBleStatus();
    toast.success(`${slot === 'kot' ? 'KOT' : 'Invoice'} printer cleared`);
  };

  const handleTestInvoicePrint = async () => {
    try {
      await printBillOrder({ ...SAMPLE_INVOICE_ORDER, createdAt: new Date().toISOString() });
    } catch (err) {
      toast.error(err?.message || 'Test Invoice print failed');
    }
  };

  const handleTestKotPrint = async () => {
    try {
      await printKotOrder(
        { ...SAMPLE_KOT_ORDER, createdAt: new Date().toISOString() },
        { staffName: user?.name || 'Staff', isReprint: false }
      );
    } catch (err) {
      toast.error(err?.message || 'Test KOT print failed');
    }
  };

  const renderPrinterSlotControls = (slot, printerCfg) => {
    const status = bleStatus[slot];
    const isBle = printerCfg.mode === 'ble';
    const isBusy = busySlot === slot;

    return (
      <div className="space-y-4">
        {/* Connection Mode Toggle */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
            Print Mode
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleModeChange(slot, 'ble')}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                isBle
                  ? 'bg-[#2C1E16] text-white border-[#D4A017] shadow-xs'
                  : 'bg-[#FAF6F0] text-[#5C4033] border-[#E8DDD0] hover:border-amber-400'
              }`}
            >
              <Bluetooth size={14} />
              <span>Bluetooth (BLE)</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange(slot, 'system')}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                !isBle
                  ? 'bg-[#2C1E16] text-white border-[#D4A017] shadow-xs'
                  : 'bg-[#FAF6F0] text-[#5C4033] border-[#E8DDD0] hover:border-amber-400'
              }`}
            >
              <Printer size={14} />
              <span>System / OS Print</span>
            </button>
          </div>
        </div>

        {/* Selected Printer Badge & Actions */}
        <div className="p-3.5 rounded-2xl bg-[#FAF6F0] border border-[#E8DDD0] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E5849] block">
                Active Printer
              </span>
              <span className="text-sm font-extrabold text-[#2C1E16] truncate block">
                {isBle
                  ? printerCfg.name || 'No BLE printer paired'
                  : 'OS Print Dialog (Bluetooth / RawBT)'}
              </span>
            </div>
            {isBle && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${
                  status.connected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <CheckCircle2 size={12} />
                {status.connected ? 'Connected' : 'Standby'}
              </span>
            )}
          </div>

          {isBle && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleScanPrinter(slot)}
                className="clay-btn clay-gold py-2 px-3 min-h-[40px] text-xs font-extrabold text-[#2C1E16] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Bluetooth size={13} />
                <span>Select Printer</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleReconnect(slot)}
                className="clay-btn clay-light py-2 px-3 min-h-[40px] text-xs font-bold text-[#2C1E16] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={isBusy ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleReconnect(slot)}
                className="clay-btn clay-light py-2 px-3 min-h-[40px] text-xs font-bold text-emerald-800 border border-emerald-200 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <PlugZap size={13} />
                <span>Connect</span>
              </button>
              <button
                type="button"
                disabled={isBusy || !printerCfg.name}
                onClick={() => handleRemovePrinter(slot)}
                className="clay-btn clay-light py-2 px-3 min-h-[40px] text-xs font-bold text-rose-700 border border-rose-200 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Trash2 size={13} />
                <span>Remove</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <main className="min-h-screen bg-[#FDF8F2] py-6 sm:py-8">
      <div className="container max-w-6xl mx-auto px-4 space-y-6">
        {isAdmin && <AdminNavTabs active="printers" />}

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <Link
              to={isAdmin ? '/admin' : '/staff/orders'}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E5849] hover:text-[#2C1E16] mb-1.5 transition"
            >
              <ArrowLeft size={14} /> {isAdmin ? 'Back to Admin Panel' : 'Back to Staff Orders'}
            </Link>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-[#F5EFE8] border border-[#E8DDD0] text-[#2C1E16] flex items-center justify-center">
                <Printer size={20} />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-[#2C1E16] m-0">
                  Printers Settings
                </h1>
                <p className="text-xs text-[#6E5849] m-0">
                  Configure Invoice &amp; KOT thermal printers, paper size, and slip layout
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Classic BT vs BLE Info Note */}
        <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 flex items-start gap-3 text-xs sm:text-sm text-[#5C4033]">
          <Info size={18} className="text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong className="text-[#2C1E16]">Classic Bluetooth (GLPrinter SPP) vs BLE:</strong>{' '}
            Use <strong>Bluetooth (BLE)</strong> for direct silent printing to BLE thermal printers on Chrome Android/Desktop.
            For Classic Bluetooth SPP printers (such as GLPrinter) or iOS/iPad, select <strong>System / OS Print</strong> (or RawBT Print Service) — if BLE is disconnected, printing automatically falls back to the OS Print Dialog.
          </div>
        </div>

        {/* Two-Card POS Printer Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* ── Card 1: Invoice Printer ── */}
          <section className="bg-white border border-[#E8DDD0] rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 pb-4 border-b border-[#F0E8DE]">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <Receipt size={18} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-[#2C1E16] m-0">
                  Invoice Printer
                </h2>
                <p className="text-xs text-[#6E5849] m-0">Customer bills &amp; GST receipts</p>
              </div>
            </div>

            {renderPrinterSlotControls('invoice', settings.invoicePrinter)}

            {/* Paper Size: 2 inch (58mm) | 3 inch (80mm) */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                Printer Size
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: '58mm', label: '2 inch (58mm)' },
                  { value: '80mm', label: '3 inch (80mm)' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateSettings({ paperWidth: opt.value })}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition ${
                      settings.paperWidth === opt.value
                        ? 'bg-[#2C1E16] text-white border-[#D4A017] shadow-xs'
                        : 'bg-[#FAF6F0] text-[#5C4033] border-[#E8DDD0] hover:border-amber-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Header & Footer Toggles */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                  Header
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-[#FAF6F0] p-1 rounded-xl border border-[#E8DDD0]">
                  {[
                    { value: true, label: 'Show' },
                    { value: false, label: 'Hide' },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => updateSettings({ showHeader: opt.value })}
                      className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                        settings.showHeader === opt.value
                          ? 'bg-[#2C1E16] text-white'
                          : 'text-[#6E5849]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E5849] mb-1.5">
                  Footer
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-[#FAF6F0] p-1 rounded-xl border border-[#E8DDD0]">
                  {[
                    { value: true, label: 'Show' },
                    { value: false, label: 'Hide' },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => updateSettings({ showFooter: opt.value })}
                      className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                        settings.showFooter === opt.value
                          ? 'bg-[#2C1E16] text-white'
                          : 'text-[#6E5849]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestInvoicePrint}
              className="clay-btn clay-gold w-full py-3 min-h-[46px] font-extrabold text-sm text-[#2C1E16] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer size={16} />
              <span>Test Print (Sample Invoice)</span>
            </button>
          </section>

          {/* ── Card 2: KOT Printer ── */}
          <section className="bg-white border border-[#E8DDD0] rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-2.5 pb-4 border-b border-[#F0E8DE]">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <ChefHat size={18} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-[#2C1E16] m-0">
                  KOT Printer
                </h2>
                <p className="text-xs text-[#6E5849] m-0">Kitchen Order Tickets (Main Kitchen)</p>
              </div>
            </div>

            {renderPrinterSlotControls('kot', settings.kotPrinter)}

            <div className="p-3.5 rounded-2xl bg-[#FAF6F0] border border-[#E8DDD0] text-xs text-[#6E5849] space-y-1">
              <div>
                <strong className="text-[#2C1E16]">Active Roll Width:</strong>{' '}
                {settings.paperWidth === '58mm' ? '2 inch (58mm)' : '3 inch (80mm)'}
              </div>
              <div>
                <strong className="text-[#2C1E16]">Slip Format:</strong> Token KOT-xxxx · Items Qty × Name · Note · Invoice No (No prices)
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestKotPrint}
              className="clay-btn clay-dark w-full py-3 min-h-[46px] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <ChefHat size={16} />
              <span>Test KOT Print (KOT-1001)</span>
            </button>
          </section>
        </div>
      </div>
    </main>
  );
}

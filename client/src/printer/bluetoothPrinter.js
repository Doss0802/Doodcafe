import { BILL_CONFIG, getPrinterSettings, savePrinterSettings } from './billConfig';
import { buildBillData } from '../utils/billUtils';
import billLogo from '../assets/bill-logo.png';

const THERMAL_GATT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

const MTU_CHUNK_SIZE = 20;
const ESC = 0x1b;
const GS = 0x1d;

// In-memory active BLE connections keyed by 'invoice' | 'kot'
const activeConnections = new Map();

export function isWebBluetoothSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
}

export function getActiveBleStatus(slot) {
  const entry = activeConnections.get(slot);
  if (!entry?.device) return { connected: false, name: '', deviceId: '' };
  return {
    connected: Boolean(entry.device.gatt?.connected && entry.characteristic),
    name: entry.device.name || 'Bluetooth Printer',
    deviceId: entry.device.id || '',
  };
}

async function resolveWritableCharacteristic(device) {
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();
  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
          return ch;
        }
      }
    } catch {
      // Skip restricted service
    }
  }
  throw new Error('No writable GATT characteristic found on this Bluetooth printer.');
}

/**
 * Scan and connect to a BLE thermal printer for a slot ('invoice' | 'kot').
 */
export async function scanAndConnectBlePrinter(slot = 'invoice') {
  if (!isWebBluetoothSupported()) {
    throw new Error('Web Bluetooth is not supported in this browser. Use System / OS Print.');
  }

  let device;
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: THERMAL_GATT_SERVICES.map((s) => ({ services: [s] })),
      optionalServices: THERMAL_GATT_SERVICES,
    });
  } catch (err) {
    // If user cancelled, propagate immediately; otherwise retry with acceptAllDevices
    if (err?.name === 'NotFoundError' && String(err?.message || '').toLowerCase().includes('cancel')) {
      throw err;
    }
    device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: THERMAL_GATT_SERVICES,
    });
  }

  const characteristic = await resolveWritableCharacteristic(device);
  activeConnections.set(slot, { device, characteristic });

  const key = slot === 'kot' ? 'kotPrinter' : 'invoicePrinter';
  savePrinterSettings({
    [key]: {
      mode: 'ble',
      name: device.name || 'BLE Thermal Printer',
      deviceId: device.id || '',
    },
  });

  return {
    connected: true,
    name: device.name || 'BLE Thermal Printer',
    deviceId: device.id || '',
  };
}

/**
 * Attempt to silently reconnect a previously paired BLE device via getDevices().
 */
export async function reconnectBlePrinter(slot = 'invoice') {
  const existing = activeConnections.get(slot);
  if (existing?.device) {
    if (existing.device.gatt?.connected && existing.characteristic) {
      return true;
    }
    try {
      const ch = await resolveWritableCharacteristic(existing.device);
      activeConnections.set(slot, { device: existing.device, characteristic: ch });
      return true;
    } catch {
      // Fall through to getDevices()
    }
  }

  if (!isWebBluetoothSupported() || typeof navigator.bluetooth.getDevices !== 'function') {
    return false;
  }

  const settings = getPrinterSettings();
  const saved = slot === 'kot' ? settings.kotPrinter : settings.invoicePrinter;
  if (!saved?.deviceId) return false;

  try {
    const devices = await navigator.bluetooth.getDevices();
    const match = devices.find((d) => d.id === saved.deviceId || (saved.name && d.name === saved.name));
    if (!match) return false;
    const ch = await resolveWritableCharacteristic(match);
    activeConnections.set(slot, { device: match, characteristic: ch });
    return true;
  } catch {
    return false;
  }
}

export function disconnectBlePrinter(slot = 'invoice') {
  const entry = activeConnections.get(slot);
  if (entry?.device?.gatt?.connected) {
    try {
      entry.device.gatt.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
  activeConnections.delete(slot);
}

async function writeEscPosBytes(slot, bytes) {
  let entry = activeConnections.get(slot);
  if (!entry?.characteristic || !entry?.device?.gatt?.connected) {
    const ok = await reconnectBlePrinter(slot);
    if (!ok) {
      throw new Error('BLE printer disconnected');
    }
    entry = activeConnections.get(slot);
  }

  const ch = entry.characteristic;
  for (let i = 0; i < bytes.length; i += MTU_CHUNK_SIZE) {
    const chunk = bytes.slice(i, i + MTU_CHUNK_SIZE);
    if (ch.properties?.writeWithoutResponse) {
      await ch.writeValueWithoutResponse(chunk);
    } else {
      await ch.writeValue(chunk);
    }
  }
}

function encodeAsciiLines(lines = []) {
  const encoder = new TextEncoder();
  return encoder.encode(lines.join('\n') + '\n');
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function padPair(left, right, width) {
  const l = String(left || '');
  const r = String(right || '');
  const gap = Math.max(1, width - l.length - r.length);
  return `${l}${' '.repeat(gap)}${r}`;
}

async function rasterizeLogoToEscPos(logoUrl, targetWidthPx = 320) {
  if (typeof document === 'undefined' || !logoUrl) return null;
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = logoUrl;
    });

    const width = Math.max(8, Math.floor(targetWidthPx / 8) * 8);
    const scale = width / (img.naturalWidth || width);
    const height = Math.max(1, Math.round((img.naturalHeight || width) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const { data } = ctx.getImageData(0, 0, width, height);
    const bytesPerRow = width / 8;
    const bitmap = new Uint8Array(bytesPerRow * height);

    for (let y = 0; y < height; y++) {
      for (let xByte = 0; xByte < bytesPerRow; xByte++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = xByte * 8 + bit;
          const idx = (y * width + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (lum < 210) {
            byteVal |= 1 << (7 - bit);
          }
        }
        bitmap[y * bytesPerRow + xByte] = byteVal;
      }
    }

    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = height & 0xff;
    const yH = (height >> 8) & 0xff;
    const header = new Uint8Array([GS, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
    return concatBytes(header, bitmap, new Uint8Array([0x0a]));
  } catch {
    return null;
  }
}

export async function printEscPosReceipt(slot, order, settings = getPrinterSettings()) {
  const cols = settings.paperWidth === '58mm' ? 32 : 48;
  const eq = '='.repeat(cols);
  const dash = '-'.repeat(cols);
  const b = buildBillData(order, {
    ...BILL_CONFIG,
    paperWidth: settings.paperWidth,
  });

  const parts = [new Uint8Array([ESC, 0x40])]; // ESC @ init

  if (settings.showHeader !== false) {
    parts.push(new Uint8Array([ESC, 0x61, 0x01])); // center align
    const logoWidth = settings.paperWidth === '58mm' ? 160 : 240;
    const logoBytes = await rasterizeLogoToEscPos(billLogo, logoWidth);
    if (logoBytes) {
      parts.push(logoBytes);
    }
    parts.push(new Uint8Array([ESC, 0x45, 0x01])); // bold on
    parts.push(encodeAsciiLines([b.config.businessName]));
    parts.push(new Uint8Array([ESC, 0x45, 0x00]));
    parts.push(
      encodeAsciiLines([
        b.config.address.slice(0, cols),
        `Ph: ${b.config.phone}`,
        ...(b.config.gstin ? [`GST: ${b.config.gstin}`] : []),
        'INVOICE',
      ])
    );
    parts.push(new Uint8Array([ESC, 0x61, 0x00]));
    parts.push(encodeAsciiLines([eq]));
  } else {
    parts.push(new Uint8Array([ESC, 0x61, 0x00]));
  }

  parts.push(
    encodeAsciiLines([
      padPair(`Date: ${b.dateStr}`, `No: ${b.billNo}`, cols),
      `Type: ${b.orderTypeLabel}`,
      ...(b.customerName ? [`Customer: ${b.customerName}`] : []),
      ...(b.customerPhone ? [`Phone: ${b.customerPhone}`] : []),
      ...(b.deliveryAddress ? [`Addr: ${b.deliveryAddress}`] : []),
      ...(b.specialInstructions ? [`Note: ${b.specialInstructions}`] : []),
      dash,
    ])
  );

  for (const it of b.items) {
    const qtyRate = `${it.quantity}x${it.rate.toFixed(0)}`;
    const amt = it.total.toFixed(2);
    parts.push(encodeAsciiLines([padPair(`${it.name.slice(0, cols - 14)} ${qtyRate}`, amt, cols)]));
  }

  const summaryLines = [dash, padPair('Items:', String(b.itemCount), cols)];
  if (b.hasDiscount) {
    summaryLines.push(padPair('Menu Bill:', `INR ${b.menuSubtotal.toFixed(2)}`, cols));
    summaryLines.push(padPair(`Offer (-${b.discountPercent}%):`, `-INR ${b.discountAmount.toFixed(2)}`, cols));
  }
  summaryLines.push(padPair('Sub Total:', `INR ${b.subtotal.toFixed(2)}`, cols));
  if (b.showTaxLines) {
    summaryLines.push(padPair(`GST (${b.taxRateLabel}%):`, `INR ${b.tax.toFixed(2)}`, cols));
  }
  parts.push(encodeAsciiLines(summaryLines));
  parts.push(new Uint8Array([ESC, 0x45, 0x01]));
  parts.push(encodeAsciiLines([padPair('TOTAL:', `INR ${b.total.toFixed(2)}`, cols)]));
  parts.push(new Uint8Array([ESC, 0x45, 0x00]));
  const splitPrintLines = (b.splitEntries || []).map((entry) =>
    padPair(`  ${entry.label}:`, `INR ${entry.amount.toFixed(2)}`, cols)
  );
  parts.push(
    encodeAsciiLines([
      dash,
      `PAYMENT: ${b.paymentMethod} (${b.paymentStatus})`,
      ...splitPrintLines,
      padPair('Paid:', `INR ${b.paidAmount.toFixed(2)}`, cols),
    ])
  );

  if (settings.showFooter !== false) {
    parts.push(encodeAsciiLines([dash]));
    parts.push(new Uint8Array([ESC, 0x61, 0x01]));
    parts.push(encodeAsciiLines([b.config.footerNote, '', '']));
  } else {
    parts.push(encodeAsciiLines(['', '']));
  }

  parts.push(new Uint8Array([GS, 0x56, 0x42, 0x00])); // Feed & cut
  await writeEscPosBytes(slot, concatBytes(...parts));
}

export async function printEscPosKot(
  slot,
  order,
  { staffName = 'Staff' } = {},
  settings = getPrinterSettings()
) {
  const cols = settings.paperWidth === '58mm' ? 32 : 48;
  const eq = '='.repeat(cols);
  const dash = '-'.repeat(cols);
  const b = buildBillData(order);
  const tokenNumber = order?.orderNumber || String(order?.id || order?._id || '').slice(-4) || '—';
  const creator = String(staffName || 'Staff').trim() || 'Staff';

  const parts = [new Uint8Array([ESC, 0x40])];

  if (settings.showHeader !== false) {
    parts.push(new Uint8Array([ESC, 0x61, 0x01, ESC, 0x45, 0x01, GS, 0x21, 0x11]));
    parts.push(encodeAsciiLines([`Token: KOT-${tokenNumber}`]));
    parts.push(new Uint8Array([GS, 0x21, 0x00]));
    parts.push(
      encodeAsciiLines([
        `Main Kitchen - ${b.orderTypeLabel}`,
        `Date: ${b.dateStr}`,
        `Created By: ${creator}`,
      ])
    );
    parts.push(new Uint8Array([ESC, 0x61, 0x00, ESC, 0x45, 0x00]));
    parts.push(encodeAsciiLines([eq]));
  } else {
    parts.push(new Uint8Array([ESC, 0x61, 0x00, ESC, 0x45, 0x00]));
  }

  parts.push(new Uint8Array([ESC, 0x45, 0x01, GS, 0x21, 0x01])); // bold + double height
  for (const it of b.items) {
    parts.push(encodeAsciiLines([`${it.quantity} X ${it.name}`]));
  }
  parts.push(new Uint8Array([GS, 0x21, 0x00, ESC, 0x45, 0x00]));

  if (b.specialInstructions) {
    parts.push(encodeAsciiLines([dash, `Note: ${b.specialInstructions}`]));
  }

  if (settings.showFooter !== false) {
    parts.push(
      encodeAsciiLines([
        dash,
        padPair('Invoice Number:', b.billNo, cols),
        padPair(`Total Items: ${b.items.length}`, `Total Qty: ${b.itemCount}`, cols),
        '',
        '',
      ])
    );
  } else {
    parts.push(encodeAsciiLines(['', '']));
  }

  parts.push(new Uint8Array([GS, 0x56, 0x42, 0x00]));
  await writeEscPosBytes(slot, concatBytes(...parts));
}

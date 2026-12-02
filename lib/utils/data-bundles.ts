import {
  canAccessDataBundles,
  type UserSession,
} from '@/lib/utils/permissions';

/** Sidebar + route gate: merchant feature on, not liquidation-only, and any data bundle permission. */
export function isDataBundlesAvailable(input: {
  featureDataBundleDistribution: boolean;
  liquidationOnlyMode: boolean;
  userSession: UserSession;
}): boolean {
  return (
    input.featureDataBundleDistribution &&
    !input.liquidationOnlyMode &&
    canAccessDataBundles(input.userSession)
  );
}

/** Reads the feature flag from the live profile first, then the session merchant. */
export function readDataBundleFeature(
  liveMerchant: { featureDataBundleDistribution?: boolean } | null | undefined,
  sessionMerchant: { featureDataBundleDistribution?: boolean } | null | undefined,
): boolean {
  return (
    (liveMerchant?.featureDataBundleDistribution ??
      sessionMerchant?.featureDataBundleDistribution) === true
  );
}

export type BatchStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED'
  | 'FAILED';

export type RowStatus =
  | 'VALID'
  | 'INVALID'
  | 'DUPLICATE'
  | 'QUEUED'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'NEEDS_RECONCILIATION';

type BadgeVariant = 'success' | 'info' | 'warning' | 'danger' | 'neutral';

export const BATCH_STATUS_META: Record<BatchStatus, { label: string; variant: BadgeVariant }> = {
  DRAFT: { label: 'Draft', variant: 'neutral' },
  PENDING_APPROVAL: { label: 'Pending approval', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'info' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  PROCESSING: { label: 'Processing', variant: 'info' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  PARTIALLY_COMPLETED: { label: 'Partially completed', variant: 'warning' },
  FAILED: { label: 'Failed', variant: 'danger' },
};

export const ROW_STATUS_META: Record<RowStatus, { label: string; variant: BadgeVariant }> = {
  VALID: { label: 'Valid', variant: 'success' },
  INVALID: { label: 'Invalid', variant: 'danger' },
  DUPLICATE: { label: 'Duplicate', variant: 'warning' },
  QUEUED: { label: 'Queued', variant: 'neutral' },
  PROCESSING: { label: 'Processing', variant: 'info' },
  SUCCESS: { label: 'Delivered', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'danger' },
  NEEDS_RECONCILIATION: { label: 'Needs reconciliation', variant: 'warning' },
};

/** Result of checking a number with its operator (MTN MoMo / Airtel Money). */
export type LookupStatus = 'PENDING' | 'VERIFIED' | 'NOT_FOUND' | 'UNVERIFIED' | 'UNSUPPORTED';

export type VerificationStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';

export const LOOKUP_STATUS_META: Record<
  LookupStatus,
  { label: string; variant: BadgeVariant; hint: string }
> = {
  PENDING: { label: 'Checking…', variant: 'neutral', hint: 'Number is being checked with its network' },
  VERIFIED: { label: 'Verified', variant: 'success', hint: 'Number is registered on its network' },
  NOT_FOUND: { label: 'Not registered', variant: 'danger', hint: 'The network has no account for this number' },
  UNVERIFIED: {
    label: 'Not verified',
    variant: 'warning',
    hint: 'The network could not be reached; only the number format and network were checked',
  },
  UNSUPPORTED: {
    label: 'Format checked',
    variant: 'neutral',
    hint: 'This network offers no number lookup; only the number format and network were checked',
  },
};

export function isVerifyingNumbers(batch: { verificationStatus?: VerificationStatus | null } | null | undefined): boolean {
  return !!batch?.verificationStatus && batch.verificationStatus !== 'COMPLETED';
}

export type ProductType = 'DATA_BUNDLE' | 'AIRTIME';

export const PRODUCT_TYPE_META: Record<ProductType, { label: string; variant: BadgeVariant }> = {
  AIRTIME: { label: 'Airtime', variant: 'info' },
  DATA_BUNDLE: { label: 'Data', variant: 'neutral' },
};

/** Defaults to data so rows from before airtime support still display. */
export function productTypeOf(row: { productType?: ProductType | null }): ProductType {
  return row.productType === 'AIRTIME' ? 'AIRTIME' : 'DATA_BUNDLE';
}

export function airtimeLabel(amount: string | number | null | undefined): string {
  return `Airtime ${formatUgx(amount)}`;
}

export const DEFAULT_AIRTIME_LIMITS = { min: 500, max: 200000 };

export function formatUgx(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return `UGX ${Number.isFinite(n) ? n.toLocaleString('en-UG', { maximumFractionDigits: 0 }) : '0'}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short' });
}

export type UploadSummary = {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  verificationStatus?: VerificationStatus;
};

/** Submit for Approval needs at least one valid record and finished number checks. */
export function canSubmitUpload(summary: UploadSummary | null | undefined): boolean {
  return !!summary && summary.validRows > 0 && !isVerifyingNumbers(summary);
}

export type DataBundleNetwork = 'MTN' | 'AIRTEL' | 'LYCA';

export const DATA_BUNDLE_NETWORKS: DataBundleNetwork[] = ['MTN', 'AIRTEL', 'LYCA'];

const NETWORK_LABELS: Record<DataBundleNetwork, string> = { MTN: 'MTN', AIRTEL: 'Airtel', LYCA: 'Lyca' };

export function networkLabel(network: string | null | undefined): string {
  if (!network) return '';
  return NETWORK_LABELS[network.toUpperCase() as DataBundleNetwork] ?? network;
}

// Keep in sync with rdbs_core/src/data-bundles/utils/phone.util.ts.
const LYCA_PREFIXES = ['726', '727'];
const MTN_PREFIXES = ['77', '78', '76', '79', '31', '39'];
const AIRTEL_PREFIXES = ['70', '71', '73', '74', '75', '20'];

/** Network from a Ugandan number (07…, 7…, 256…, +256…); null when unknown or incomplete. */
export function detectNetwork(phone: string): DataBundleNetwork | null {
  let digits = phone.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!/^\d+$/.test(digits)) return null;
  let national: string;
  if (digits.startsWith('256')) national = digits.slice(3);
  else if (digits.startsWith('0')) national = digits.slice(1);
  else national = digits;
  if (national.length < 3) return null;
  if (LYCA_PREFIXES.includes(national.slice(0, 3))) return 'LYCA';
  if (MTN_PREFIXES.includes(national.slice(0, 2))) return 'MTN';
  if (AIRTEL_PREFIXES.includes(national.slice(0, 2))) return 'AIRTEL';
  return null;
}

const VALIDITY_ORDER = ['Day', 'Week', 'Month', 'NonExpiry'];

const VALIDITY_LABELS: Record<string, string> = {
  Day: 'Daily',
  Week: 'Weekly',
  Month: 'Monthly',
  NonExpiry: 'No Expiry',
  Freedom: 'No Expiry', // legacy seed token before AT confirmed NonExpiry
};

/** Customer-facing validity label (NonExpiry → No Expiry). */
export function validityLabel(validity: string | null | undefined): string {
  if (!validity) return '';
  return VALIDITY_LABELS[validity] ?? validity;
}

/** Active products split by network, each sorted Daily → Weekly → Monthly → No Expiry then by price. */
export function productsByNetwork<
  T extends { network: string; validity: string; price: string },
>(products: T[]): Record<DataBundleNetwork, T[]> {
  const grouped: Record<DataBundleNetwork, T[]> = { MTN: [], AIRTEL: [], LYCA: [] };
  for (const p of products) {
    const network = p.network.toUpperCase() as DataBundleNetwork;
    if (grouped[network]) grouped[network].push(p);
  }
  const rank = (v: string) => {
    const i = VALIDITY_ORDER.indexOf(v);
    return i === -1 ? VALIDITY_ORDER.length : i;
  };
  for (const network of DATA_BUNDLE_NETWORKS) {
    grouped[network].sort(
      (a, b) => rank(a.validity) - rank(b.validity) || Number(a.price) - Number(b.price),
    );
  }
  return grouped;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Client-side pre-check; the server re-validates everything. */
export function precheckUploadFile(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return 'Only .xlsx Excel files are supported. Download the template to get started.';
  }
  if (file.size === 0) return 'The selected file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'The file is larger than 5 MB.';
  return null;
}

/** Extracts a readable message from an axios error response. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  const message = data?.message;
  if (Array.isArray(message) && message.length) return message.join('. ');
  if (typeof message === 'string' && message.trim()) return message;
  return fallback;
}

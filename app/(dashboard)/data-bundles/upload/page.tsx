'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Download, FileSpreadsheet, Loader2, Send, Trash2, UploadCloud } from 'lucide-react';
import { AccessDenied } from '@/app/components/AccessDenied';
import {
  dataBundlesApi,
  saveBlob,
  type DataBundleBatch,
  type DataBundleRow,
  type UploadResult,
} from '@/lib/api/data-bundles.api';
import {
  useDataBundleBatch,
  useDataBundleProducts,
  useDiscardBatch,
  useSubmitBatch,
} from '@/lib/hooks/useDataBundles';
import {
  DATA_BUNDLE_NETWORKS,
  type DataBundleNetwork,
  apiErrorMessage,
  canSubmitUpload,
  formatUgx,
  isVerifyingNumbers,
  networkLabel,
  precheckUploadFile,
  productsByNetwork,
  validityLabel,
} from '@/lib/utils/data-bundles';
import { useDataBundleAccessContext } from '../_components/DataBundleAccessContext';
import {
  ProductTypeBadge,
  RecipientCell,
  RowStatusBadge,
  StatCard,
  VerifyingNumbersBanner,
  rowProductText,
} from '../_components/shared';

type Phase = 'idle' | 'uploading' | 'validating' | 'done';
type RowFilter = 'ALL' | 'VALID' | 'INVALID' | 'DUPLICATE';
const PREVIEW_PAGE_SIZE = 25;
/** Radix Select cannot use an empty value, so "per row" needs its own sentinel. */
const PER_ROW_BUNDLE = '__per_row__';
const NO_PAGE_BUNDLES: Record<DataBundleNetwork, string> = {
  MTN: PER_ROW_BUNDLE,
  AIRTEL: PER_ROW_BUNDLE,
  LYCA: PER_ROW_BUNDLE,
};

const pageBundleValue = (value: string) => (value === PER_ROW_BUNDLE ? undefined : value);

/** Rows endpoint page size limit. */
const ROWS_PAGE_LIMIT = 100;

async function fetchAllRows(batchId: string, total: number): Promise<DataBundleRow[]> {
  const pages = Math.max(1, Math.ceil(total / ROWS_PAGE_LIMIT));
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      dataBundlesApi.listRows(batchId, { page: i + 1, limit: ROWS_PAGE_LIMIT }),
    ),
  );
  return results.flatMap((r) => r.items);
}

/** Apply the verified batch (number checks done) to the upload preview. */
function applyVerification(
  result: UploadResult,
  batch: DataBundleBatch,
  rows: DataBundleRow[],
): UploadResult {
  const byRow = new Map(rows.map((r) => [r.rowNumber, r]));
  return {
    ...result,
    batch: { ...result.batch, verificationStatus: batch.verificationStatus },
    summary: {
      ...result.summary,
      validRows: batch.validRows,
      invalidRows: batch.invalidRows,
      duplicateRows: batch.duplicateRows,
      totalAmount: batch.totalAmount,
      verificationStatus: batch.verificationStatus,
    },
    rows: result.rows.map((r) => {
      const fresh = byRow.get(r.rowNumber);
      if (!fresh) return r;
      return {
        ...r,
        status: fresh.status as UploadResult['rows'][number]['status'],
        errors: fresh.validationErrors ?? r.errors,
        lookupStatus: fresh.lookupStatus,
        recipientName: fresh.recipientName,
      };
    }),
  };
}

export default function DataBundlesUploadPage() {
  const router = useRouter();
  const access = useDataBundleAccessContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [pageBundles, setPageBundles] = useState(NO_PAGE_BUNDLES);
  const [isDragging, setIsDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [filter, setFilter] = useState<RowFilter>('ALL');
  const [previewPage, setPreviewPage] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const submit = useSubmitBatch();
  const discard = useDiscardBatch();
  const products = useDataBundleProducts(access.can.upload);
  const byNetwork = useMemo(() => productsByNetwork(products.data ?? []), [products.data]);
  const anyPageBundle = DATA_BUNDLE_NETWORKS.some((n) => pageBundles[n] !== PER_ROW_BUNDLE);
  const verifying = isVerifyingNumbers(result?.summary);
  const verifyingBatch = useDataBundleBatch(verifying ? result?.batch.id : undefined);

  useEffect(() => {
    const batch = verifyingBatch.data;
    if (!result || !verifying || !batch || batch.id !== result.batch.id || isVerifyingNumbers(batch)) {
      return;
    }
    let cancelled = false;
    fetchAllRows(batch.id, result.summary.totalRows)
      .then((rows) => {
        if (cancelled) return;
        setResult(applyVerification(result, batch, rows));
        const notFound = rows.filter((r) => r.lookupStatus === 'NOT_FOUND').length;
        if (notFound > 0) {
          toast.warning(`${notFound} number(s) are not registered on their network and were marked invalid`);
        } else {
          toast.success('All numbers checked');
        }
      })
      .catch((e) => {
        if (!cancelled) toast.error(apiErrorMessage(e, 'Could not load the verified rows'));
      });
    return () => {
      cancelled = true;
    };
  }, [verifyingBatch.data, verifying, result]);

  const filteredRows = useMemo(
    () => (result?.rows ?? []).filter((r) => filter === 'ALL' || r.status === filter),
    [result, filter],
  );
  const previewRows = filteredRows.slice(
    (previewPage - 1) * PREVIEW_PAGE_SIZE,
    previewPage * PREVIEW_PAGE_SIZE,
  );
  const previewPages = Math.max(1, Math.ceil(filteredRows.length / PREVIEW_PAGE_SIZE));

  if (!access.can.upload) {
    return <AccessDenied description="You do not have permission to upload airtime and bundle batches." />;
  }

  const pickFile = (files: FileList | null) => {
    const picked = files?.[0];
    if (!picked) return;
    const problem = precheckUploadFile(picked);
    if (problem) {
      setError(problem);
      toast.error(problem);
      return;
    }
    setError(null);
    setResult(null);
    setFile(picked);
  };

  const downloadTemplate = async () => {
    try {
      setDownloading(true);
      saveBlob(await dataBundlesApi.downloadTemplate(), 'airtime-and-bundles-template.xlsx');
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Failed to download the template'));
    } finally {
      setDownloading(false);
    }
  };

  const validate = async () => {
    if (!file) return;
    setError(null);
    setPhase('uploading');
    setProgress(0);
    try {
      const res = await dataBundlesApi.uploadBatch(
        file,
        {
          description: description.trim() || undefined,
          bundleMtn: pageBundleValue(pageBundles.MTN),
          bundleAirtel: pageBundleValue(pageBundles.AIRTEL),
          bundleLyca: pageBundleValue(pageBundles.LYCA),
        },
        (p) => {
          setProgress(p);
          if (p >= 100) setPhase('validating');
        },
      );
      setResult(res);
      setFilter(res.summary.invalidRows + res.summary.duplicateRows > 0 ? 'ALL' : 'VALID');
      setPreviewPage(1);
      setPhase('done');
      if (res.summary.validRows === 0) {
        toast.error('No valid records found. Fix the errors and upload again.');
      } else if (isVerifyingNumbers(res.summary)) {
        toast.success(`${res.summary.validRows} record(s) passed validation; verifying numbers with the networks…`);
      } else {
        toast.success(`${res.summary.validRows} valid record(s) ready for approval`);
      }
    } catch (e) {
      const message = apiErrorMessage(e, 'Upload failed. Please check the file and try again.');
      setError(message);
      setPhase('idle');
      toast.error(message);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setPhase('idle');
    setProgress(0);
    setDescription('');
    setPageBundles(NO_PAGE_BUNDLES);
    if (inputRef.current) inputRef.current.value = '';
  };

  const onSubmit = async () => {
    if (!result) return;
    await submit.mutateAsync(result.batch.id);
    router.push(`/data-bundles/batches/${result.batch.id}`);
  };

  const onDiscard = async () => {
    if (!result) return;
    await discard.mutateAsync(result.batch.id);
    reset();
  };

  const busy = phase === 'uploading' || phase === 'validating';

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <CardTitle>Upload recipients</CardTitle>
            <CardDescription>
              One file can mix airtime and data bundles. For airtime, set Type to Airtime and enter
              an Amount. For data, choose a bundle per row, or choose one per network here and leave
              the Bundle column empty. Bundle prices come from RukaPay; validation does not send
              anything, and the batch goes to a checker for approval.
            </CardDescription>
          </div>
          <Button onClick={downloadTemplate} disabled={downloading}>
            {downloading ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Download className="h-4 w-4 mr-2" />
            )}
            Download Template
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="grid gap-3 md:grid-cols-3">
              {DATA_BUNDLE_NETWORKS.map((network) => {
                const options = byNetwork[network];
                const id = `bundle-${network.toLowerCase()}`;
                return (
                  <div key={network} className="space-y-1">
                    <Label htmlFor={id}>Bundle for {networkLabel(network)} numbers (optional)</Label>
                    <Select
                      value={pageBundles[network]}
                      onValueChange={(value) => setPageBundles((prev) => ({ ...prev, [network]: value }))}
                      disabled={busy || phase === 'done' || products.isLoading || options.length === 0}
                    >
                      <SelectTrigger id={id}>
                        <SelectValue
                          placeholder={products.isLoading ? 'Loading bundles…' : 'Choose a bundle'}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={PER_ROW_BUNDLE}>Set per row in the file</SelectItem>
                        {options.map((p) => (
                          <SelectItem key={p.bundleCode} value={p.bundleCode}>
                            {p.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-gray-500">
              {anyPageBundle
                ? 'Data rows with an empty Bundle get the bundle chosen for their network. A Bundle typed on a row overrides it. Airtime rows are not affected.'
                : 'Each data row needs a Bundle: pick one from the template list or type the type and price, e.g. Daily 2000. Airtime rows need an Amount instead.'}
            </p>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Choose Excel file"
            disabled={busy}
            onChange={(e) => pickFile(e.target.files)}
          />
          <div
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !busy) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              if (!busy) setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!busy) pickFile(e.dataTransfer.files);
            }}
            onClick={() => !busy && inputRef.current?.click()}
            className={[
              'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isDragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 bg-muted/30',
              busy ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-primary/50',
            ].join(' ')}
          >
            {file ? (
              <>
                <FileSpreadsheet className="h-10 w-10 text-green-600" />
                <p className="font-medium text-gray-900 break-all">{file.name}</p>
                <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB · click to change</p>
              </>
            ) : (
              <>
                <UploadCloud className="h-10 w-10 text-gray-400" />
                <p className="font-medium text-gray-900">Drag and drop your Excel file here</p>
                <p className="text-xs text-gray-500">or click to browse · .xlsx only · up to 5 MB · 1,000 rows</p>
              </>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="batch-description">Description (optional)</Label>
            <Input
              id="batch-description"
              value={description}
              maxLength={255}
              disabled={busy || phase === 'done'}
              placeholder="e.g. November staff airtime and data allowance"
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {busy && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-gray-600">
                <span>{phase === 'uploading' ? 'Uploading…' : 'Validating records…'}</span>
                <span>{phase === 'uploading' ? `${progress}%` : ''}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
                <div
                  className={`h-full bg-primary transition-all ${phase === 'validating' ? 'animate-pulse w-full' : ''}`}
                  style={phase === 'uploading' ? { width: `${progress}%` } : undefined}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
          )}

          <div className="flex flex-wrap gap-2">
            {phase !== 'done' && (
              <Button onClick={validate} disabled={!file || busy}>
                {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Validate file
              </Button>
            )}
            {(file || result) && !busy && (
              <Button variant="ghost" onClick={result ? onDiscard : reset} disabled={discard.isPending}>
                <Trash2 className="h-4 w-4 mr-2" />
                {result ? 'Discard draft' : 'Clear'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Total rows" value={result.summary.totalRows} />
            <StatCard label="Valid" value={result.summary.validRows} tone="text-green-600" />
            <StatCard label="Invalid" value={result.summary.invalidRows} tone="text-red-600" />
            <StatCard label="Duplicates" value={result.summary.duplicateRows} tone="text-amber-600" />
            <StatCard label="Total value" value={formatUgx(result.summary.totalAmount)} tone="text-blue-600" />
          </div>

          {verifying && (
            <VerifyingNumbersBanner
              pending={verifyingBatch.data?.pendingLookupCount ?? result.summary.validRows}
              total={result.summary.validRows}
            />
          )}

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle>Preview · {result.batch.batchNumber}</CardTitle>
                <CardDescription>
                  Only valid rows are submitted. Invalid and duplicate rows are kept for reference.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1">
                {(['ALL', 'VALID', 'INVALID', 'DUPLICATE'] as RowFilter[]).map((f) => (
                  <Button
                    key={f}
                    size="sm"
                    variant={filter === f ? 'default' : 'outline'}
                    onClick={() => {
                      setFilter(f);
                      setPreviewPage(1);
                    }}
                  >
                    {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Airtime / Bundle</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Name / Note</TableHead>
                      <TableHead>Errors</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.map((r) => (
                      <TableRow key={r.rowNumber}>
                        <TableCell>{r.rowNumber}</TableCell>
                        <TableCell>
                          <RowStatusBadge status={r.status} />
                        </TableCell>
                        <TableCell>
                          <RecipientCell row={r} />
                        </TableCell>
                        <TableCell>
                          <ProductTypeBadge type={r.productType} />
                        </TableCell>
                        <TableCell>
                          {rowProductText(r)}
                          {r.bundleCode && (
                            <div className="text-xs text-gray-500">
                              {r.quantity}
                              {r.unit}{' '}
                              {r.validity && `/ ${validityLabel(r.validity)}`}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {r.unitPrice ? formatUgx(r.unitPrice) : '—'}
                        </TableCell>
                        <TableCell className="text-xs">{r.recipientNote ?? '—'}</TableCell>
                        <TableCell className="text-xs text-red-600 min-w-[200px]">
                          {r.errors.join('; ')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {filteredRows.length > PREVIEW_PAGE_SIZE && (
                <div className="flex items-center justify-end gap-2 pt-4 text-sm">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage(previewPage - 1)}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {previewPage} of {previewPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={previewPage >= previewPages}
                    onClick={() => setPreviewPage(previewPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border bg-white p-4">
            <p className="text-sm text-gray-600">
              {verifying
                ? 'Numbers are being verified with MTN and Airtel. You can submit once this finishes.'
                : canSubmitUpload(result.summary)
                  ? `${result.summary.validRows} recipient(s) totalling ${formatUgx(result.summary.totalAmount)} will be sent to a checker for approval.`
                  : 'There are no valid records to submit. Fix the errors in your file and upload it again.'}
            </p>
            <Button onClick={onSubmit} disabled={!canSubmitUpload(result.summary) || submit.isPending}>
              {submit.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Submit for Approval
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

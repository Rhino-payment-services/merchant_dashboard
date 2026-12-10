'use client'

import { useEffect, useState } from 'react'
import apiClient from '@/lib/api/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type Pending = {
  resolve: (otp: string) => void
  reject: (error: Error) => void
}

let openPrompt: ((pending: Pending) => void) | null = null

const INBOUND_MODES = new Set(['MNO_TO_WALLET', 'WALLET_TOPUP_PULL'])

/** Ask the signed-in merchant for a payment OTP. Cancelling rejects. */
export function confirmMerchantPaymentOtp(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!openPrompt) {
      reject(new Error('Payment confirmation is not ready. Refresh the page and try again.'))
      return
    }
    openPrompt({ resolve, reject })
  })
}

/** Attach an OTP to a merchant debit. Top-ups that pull from a phone are skipped. */
export async function withMerchantPaymentOtp<T extends Record<string, any>>(
  data: T,
): Promise<T & { otp?: string }> {
  const mode = String(data.mode || data.transactionType || '')
  if (INBOUND_MODES.has(mode) || data.otp) return data
  const otp = await confirmMerchantPaymentOtp()
  return { ...data, otp }
}

export function MerchantPaymentOtpDialog() {
  const [pending, setPending] = useState<Pending | null>(null)
  const [otp, setOtp] = useState('')
  const [maskedPhone, setMaskedPhone] = useState('your phone')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sendNonce, setSendNonce] = useState(0)

  useEffect(() => {
    openPrompt = (next) => {
      setOtp('')
      setError('')
      setSendNonce(0)
      setPending(next)
    }
    return () => {
      openPrompt = null
    }
  }, [])

  useEffect(() => {
    if (!pending) return
    let cancelled = false
    setSending(true)
    setError('')
    apiClient
      .post('/transactions/payment-otp')
      .then((response) => {
        if (cancelled) return
        const masked = response.data?.maskedPhone
        if (typeof masked === 'string' && masked) setMaskedPhone(masked)
      })
      .catch((err) => {
        if (cancelled) return
        const message =
          err?.response?.data?.message ||
          err?.message ||
          'Could not send the OTP'
        setError(Array.isArray(message) ? message.join(', ') : String(message))
      })
      .finally(() => {
        if (!cancelled) setSending(false)
      })
    return () => {
      cancelled = true
    }
  }, [pending, sendNonce])

  if (!pending) return null

  const close = (result?: string) => {
    const current = pending
    setPending(null)
    setOtp('')
    if (!current) return
    if (result) current.resolve(result)
    else current.reject(new Error('Payment cancelled'))
  }

  // Rendered as a Radix Dialog so it stacks above other Radix modals (e.g. the
  // single-payment review dialog). A plain fixed <div> sits outside their focus
  // trap and `pointer-events: none` body lock, which made the input unusable.
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent
        className="z-[100] max-w-sm"
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          document.getElementById('merchant-payment-otp-input')?.focus()
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const code = otp.replace(/\D/g, '')
            if (!/^\d{4,8}$/.test(code)) {
              setError('Enter the OTP from the SMS')
              return
            }
            close(code)
          }}
        >
          <DialogHeader>
            <DialogTitle>Confirm payment</DialogTitle>
            <DialogDescription>
              {sending
                ? 'Sending a code to your phone…'
                : `Enter the OTP sent to ${maskedPhone}. This confirms the payout and does not sign you out.`}
            </DialogDescription>
          </DialogHeader>
          <input
            id="merchant-payment-otp-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={otp}
            onChange={(event) => {
              setOtp(event.target.value)
              setError('')
            }}
            className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-lg tracking-widest"
            placeholder="OTP"
          />
          {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
          <div className="mt-5 flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={sending}
              onClick={() => setSendNonce((n) => n + 1)}
            >
              Resend code
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => close()}>
                Cancel
              </Button>
              <Button type="submit" disabled={sending}>
                Confirm
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

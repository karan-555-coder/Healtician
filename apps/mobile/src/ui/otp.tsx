import { useEffect, useState } from 'react'
import { C } from '@/lib/theme'
import { Field, Link, Note, Row, T } from './index'

export interface Otp { demoCode?: string; expiresInSec: number }
/** Code entry. In demo mode no SMS is sent, so the server returns the code and we show it. */
export const OtpEntry = ({ otp, to, value, onChange, resend }: { otp: Otp; to: string; value: string; onChange: (s: string) => void; resend: () => Promise<unknown> }) => {
  const [left, setLeft] = useState(30)
  useEffect(() => setLeft(30), [otp])
  useEffect(() => { if (left > 0) { const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t) } }, [left])
  return (
    <>
      <T c={C.sub}>{otp.demoCode ? `Enter the code for ${to}.` : `We sent a 6-digit code to ${to}.`}</T>
      {otp.demoCode && <Note tone="warning" icon="flask-outline">Demo mode: no message is sent. Your code is {otp.demoCode}.</Note>}
      <Field label="6-digit code" value={value} onChangeText={(x) => onChange(x.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoFocus autoComplete="one-time-code" textContentType="oneTimeCode" style={{ letterSpacing: 8, fontSize: 20 }} />
      <Row>{left > 0 ? <T v="small" c={C.sub}>You can ask for a new code in {left} s</T> : <Link label="Send a new code" onPress={resend} />}</Row>
    </>
  )
}

# Razorpay Integration - Phase 5

## Environment Variables

Add the following to your `.env` file (server-side only, never expose to client):

```bash
# Razorpay credentials from Dashboard > Settings > API Keys
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx

# Webhook secret from Dashboard > Settings > Webhooks > Signing Secret
RAZORPAY_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxx
```

**Important:** Never commit these to version control. Use `.env.local` for local development.

---

## Razorpay Dashboard Webhook Configuration

### 1. Create Webhook Endpoint

1. Log into [Razorpay Dashboard](https://dashboard.razorpay.com/)
2. Navigate to **Settings** → **Webhooks**
3. Click **Add Webhook**
4. Configure:
   - **Webhook URL**: `https://your-domain.com/api/webhooks/razorpay`
   - **Events to subscribe**:
     - `payment.captured`
     - `payment.failed`
     - `payment.authorized`
     - `refund.created`
     - `refund.processed`
   - **Secret**: Copy the generated signing secret to `RAZORPAY_WEBHOOK_SECRET`

### 2. Test Webhook (Development)

For local development, use ngrok or similar:

```bash
ngrok http 3000
# Use the https URL: https://xxxx.ngrok.io/api/webhooks/razorpay
```

### 3. Webhook Verification

The webhook endpoint verifies signatures using the raw request body:

```typescript
// Server-side verification (implemented in payment-service.ts)
const isValid = verifyRazorpayWebhookSignature({
  payload: rawBody,
  signature: request.headers.get("x-razorpay-signature"),
});
```

---

## Payment Flow

### 1. Create Order (Server-side)

```
POST /api/payments/create-order
{
  "orderId": "uuid-from-firestore",
  "mode": "full" | "advance"
}

Response:
{
  "razorpayOrderId": "order_xxx",
  "amount": 100.00,
  "amountMinor": 10000,
  "currency": "INR",
  "keyId": "rzp_test_xxx",
  "paymentId": "internal-payment-uuid"
}
```

### 2. Client Opens Razorpay Checkout

```javascript
const options = {
  key: keyId,
  amount: amountMinor,
  currency: "INR",
  name: "Xeroxmate",
  order_id: razorpayOrderId,
  handler: (response) => {
    // Verify on server
    fetch("/api/payments/verify", {
      method: "POST",
      body: JSON.stringify({
        orderId,
        razorpayOrderId: response.razorpay_order_id,
        razorpayPaymentId: response.razorpay_payment_id,
        razorpaySignature: response.razorpay_signature,
      }),
    });
  },
};
```

### 3. Verify Payment (Server-side)

```
POST /api/payments/verify
{
  "orderId": "uuid",
  "razorpayOrderId": "order_xxx",
  "razorpayPaymentId": "pay_xxx",
  "razorpaySignature": "signature_from_razorpay"
}
```

### 4. Webhook Processing (Async, Idempotent)

The webhook handler:
- Verifies webhook signature using `RAZORPAY_WEBHOOK_SECRET`
- Checks idempotency via `webhookEvents` collection (event ID as document ID)
- Processes events: `payment.captured`, `payment.failed`, `refund.created`, etc.
- Reconciles order payment status atomically
- Never double-credits an order

---

## Security Rules Implemented

✅ **Never trust browser callback alone** - Server verifies via `/api/payments/verify` AND webhook  
✅ **Never trust client-provided amount** - Amount calculated server-side from stored order  
✅ **Never expose secrets** - Keys only in server environment variables  
✅ **Verify payment belongs to order/customer** - Cross-check orderId, customerId, paymentId  
✅ **Don't mark paid before verification** - Order status updated only after capture confirmation  
✅ **Handle out-of-order/duplicate webhooks** - Idempotency via `webhookEvents` collection  

---

## Database Schema

### payments/{paymentId}
```typescript
{
  orderId: string,
  customerId: string,
  gateway: "razorpay",
  razorpayOrderId: string,
  razorpayPaymentId: string | null,
  razorpaySignature: string | null,
  amount: number,           // INR rupees
  amountMinor: number,      // Paise
  currency: "INR",
  status: "created" | "pending" | "authorized" | "captured" | "failed" | "refunded",
  isAdvance: boolean,
  failureReason: string | null,
  method: string | null,    // upi, card, netbanking, etc.
  processedEventIds: string[],
  createdAt: Timestamp,
  updatedAt: Timestamp,
}
```

### webhookEvents/{eventId}
```typescript
{
  provider: "razorpay",
  eventType: "payment.captured" | "payment.failed" | ...,
  eventId: string,           // Razorpay event ID (idempotency key)
  orderId: string | null,
  paymentId: string | null,
  status: "received" | "processed" | "ignored" | "failed",
  error: string | null,
  payloadFingerprint: string,
  receivedAt: Timestamp,
  processedAt: Timestamp | null,
}
```

### orders/{orderId} (payment fields)
```typescript
{
  paymentStatus: "not_required" | "pending" | "authorized" | "captured" | "partially_paid" | "failed" | "refunded",
  amountPaid: number,
  balanceDue: number,
  latestPaymentId: string | null,
  // ...
}
```

---

## Testing Checklist

### Test Mode (Razorpay Test Credentials)
- [ ] Create test order via `/api/payments/create-order`
- [ ] Complete payment via Razorpay Checkout (test cards)
- [ ] Verify payment via `/api/payments/verify`
- [ ] Check webhook receives `payment.captured`
- [ ] Verify order paymentStatus = "captured"
- [ ] Verify amountPaid = totalAmount
- [ ] Test payment failure flow
- [ ] Test webhook idempotency (re-send same event)
- [ ] Test advance payment (50%) flow
- [ ] Test partial payment reconciliation

### Test Cards (Razorpay)
- Success: 4111 1111 1111 1111 (any future expiry, any CVV)
- Failure: 4000 0000 0000 0002 (any future expiry, any CVV)

### Production Checklist
- [ ] Switch to live API keys
- [ ] Update webhook URL to production domain
- [ ] Verify webhook secret matches
- [ ] Test with real payment methods
- [ ] Monitor webhook delivery in Razorpay Dashboard

---

## Error Codes

| Code | HTTP | Description |
|------|------|-------------|
| `ORDER_NOT_FOUND` | 404 | Order doesn't exist or not owned by user |
| `ORDER_ALREADY_PAID` | 409 | Order already fully paid |
| `INVALID_PAYMENT_METHOD` | 400 | Order doesn't support online payment |
| `ORDER_CANCELLED` | 409 | Cannot pay for cancelled order |
| `NOTHING_TO_PAY` | 400 | Balance due is zero |
| `PAYMENT_NOT_FOUND` | 404 | Payment record missing |
| `UNAUTHORIZED` | 403 | Payment doesn't belong to user |
| `PAYMENT_ALREADY_PROCESSED` | 409 | Duplicate verification attempt |
| `INVALID_SIGNATURE` | 400 | Razorpay signature verification failed |
| `PAYMENT_NOT_CAPTURED` | 400 | Payment not in captured state |
| `AMOUNT_MISMATCH` | 400 | Captured amount ≠ expected amount |
| `ORDER_ID_MISMATCH` | 400 | Payment order ID mismatch |

---

## Handling Browser Close After Payment

If user closes browser after Razorpay Checkout success but before `/api/payments/verify`:

1. **Webhook saves the day** - `payment.captured` webhook fires asynchronously
2. **Webhook reconciles order** - Updates `amountPaid`, `paymentStatus`, `balanceDue`
3. **Client can check status** - Poll `/api/orders/{orderId}` on page load
4. **Idempotent verification** - If user returns, `/api/payments/verify` handles already-captured payment

No payment is lost due to browser close.

---

## Partial Payments / Advance Payments

For `razorpay_advance` payment method:
- Server calculates advance = 50% of total (rounded)
- Creates Razorpay order for advance amount only
- Marks payment record with `isAdvance: true`
- Order `paymentStatus` becomes `partially_paid` after capture
- Balance due = total - advance
- Shop can collect remaining at counter/delivery

---

## Refund Handling

Webhook processes:
- `refund.created` → Marks payment `status: "refunded"`
- `refund.processed` → Confirms refund completion
- Updates order `paymentStatus: "refunded"` and `balanceDue: totalAmount`

---

## Monitoring

Check webhook health in:
- Razorpay Dashboard → Webhooks → Delivery logs
- Firestore `webhookEvents` collection for processing status
- Application logs for `Webhook processing failed` errors
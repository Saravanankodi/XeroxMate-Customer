
import "server-only";

import {
  FieldValue,
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";

import {
  ORDERS_COLLECTION,
  REVIEWS_COLLECTION,
  type OrderDocument,
  type ReviewApi,
  type ReviewDocument,
} from "@/server/order/order-types";

export type SubmitReviewInput = {
  orderId: string;
  rating: number;
  comment: string;
};

type SubmitReviewResult = {
  review: ReviewApi;
};

export async function submitReviewForCustomer(
  db: Firestore,
  customerId: string,
  input: SubmitReviewInput
): Promise<SubmitReviewResult> {
  // 1. Validate the authenticated customer.
  if (!customerId?.trim()) {
    throw new Error("Authentication required.");
  }

  // 2. Validate the submitted fields.
  const orderId = input.orderId?.trim();
  const comment = input.comment?.trim();

  if (!orderId) {
    throw new Error("Order ID is required.");
  }

  if (
    !Number.isInteger(input.rating) ||
    input.rating < 1 ||
    input.rating > 5
  ) {
    throw new Error("Rating must be between 1 and 5.");
  }

  if (typeof input.comment !== "string") {
    throw new Error("A valid comment is required.");
  }

  if (comment.length > 1000) {
    throw new Error("Comment cannot exceed 1000 characters.");
  }

  // 3. Use the order ID as the review document ID.
  const orderRef = db.collection(ORDERS_COLLECTION).doc(orderId);
  const reviewRef = db.collection(REVIEWS_COLLECTION).doc(orderId);

  // 4. Create the review and update the order in one transaction.
  await db.runTransaction(async (transaction) => {
    // Read both documents before performing any writes.
    const orderSnapshot = await transaction.get(orderRef);
    const reviewSnapshot = await transaction.get(reviewRef);

    if (!orderSnapshot.exists) {
      throw new Error("Order not found.");
    }

    if (reviewSnapshot.exists) {
      throw new Error("A review has already been submitted for this order.");
    }

    const order = orderSnapshot.data() as OrderDocument;

    // 5. Confirm that this order belongs to the logged-in customer.
    if (order.customerId !== customerId) {
      throw new Error("You are not allowed to review this order.");
    }

    // 6. Only completed orders can be reviewed.
    if (String(order.orderStatus).toLowerCase() !== "completed") {
      throw new Error("You can review an order only after it is completed.");
    }

    // 7. Get the shop ID from the order—not from the client request.
    if (!order.shopId) {
      throw new Error("Shop information is missing from this order.");
    }

    const createdAt = FieldValue.serverTimestamp();

    const reviewData = {
      orderId,
      customerId,
      shopId: order.shopId,
      rating: input.rating,
      comment,
      createdAt,
    };

    // 8. Save the review in reviews/{orderId}.
    transaction.set(reviewRef, reviewData);

    // 9. Save a summary on the order as well.
    // This lets the order details page know that a review exists.
    transaction.update(orderRef, {
      review: {
        rating: input.rating,
        comment,
        createdAt,
      },
    });
  });

  // 10. Read the saved review after the transaction so that the
  // server timestamp has been resolved by Firestore.
  const savedReviewSnapshot = await reviewRef.get();

  if (!savedReviewSnapshot.exists) {
    throw new Error("Review was saved but could not be retrieved.");
  }

  const savedReview = savedReviewSnapshot.data() as ReviewDocument;

  const timestamp = savedReview.createdAt as
    | Timestamp
    | Date
    | string
    | undefined;

  let createdAtIso: string;

  if (timestamp instanceof Timestamp) {
    createdAtIso = timestamp.toDate().toISOString();
  } else if (timestamp instanceof Date) {
    createdAtIso = timestamp.toISOString();
  } else if (typeof timestamp === "string") {
    createdAtIso = timestamp;
  } else {
    throw new Error("Unable to read the review creation timestamp.");
  }

  const review: ReviewApi = {
     id: savedReviewSnapshot.id,
    orderCode: savedReview.orderCode,
    customerId: savedReview.customerId,
    customerName: savedReview.customerName,
    shopId: savedReview.shopId,
    rating: savedReview.rating,
    comment: savedReview.comment,
    createdAt: createdAtIso,
  };

  return { review };
}

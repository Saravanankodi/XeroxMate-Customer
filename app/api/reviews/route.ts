
import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { getAdminDb } from "@/server/firebase/admin";
import { submitReviewForCustomer } from "@/server/reviews/review-service";


export async function POST(request: Request) {
  try {
    // 1. Verify customer authentication.
    const user = await getSessionUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in." },
        { status: 401 }
      );
    }

    // 2. Read request body.
    const body: unknown = await request.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const { orderId, rating, comment } =
      body as Record<string, unknown>;

    // 3. Validate request fields.
    if (
      typeof orderId !== "string" ||
      !orderId.trim() ||
      typeof rating !== "number" ||
      typeof comment !== "string"
    ) {
      return NextResponse.json(
        { error: "Order ID, rating, and comment are required." },
        { status: 400 }
      );
    }

    // 4. Save review using the authenticated customer's UID.
    const result = await submitReviewForCustomer(
      getAdminDb(),
      user.uid,
      {
        orderId,
        rating,
        comment,
      }
    );

    // 5. Return successful response.
    return NextResponse.json(
      {
        ok: true,
        message: "Review submitted successfully.",
        review: result.review,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/reviews failed:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Unable to submit review.";

    // Expected review validation and business errors.
    const statusByMessage: Record<string, number> = {
      "Order ID is required.": 400,
      "Rating must be between 1 and 5.": 400,
      "A valid comment is required.": 400,
      "Comment cannot exceed 1000 characters.": 400,
      "Order not found.": 404,
      "You are not allowed to review this order.": 403,
      "You can review an order only after it is completed.": 400,
      "A review has already been submitted for this order.": 409,
      "Shop information is missing from this order.": 400,
      "Authentication required.": 401,
    };

    const status = statusByMessage[message] ?? 500;

    return NextResponse.json(
      {
        error:
          status === 500
            ? "Unable to submit review. Please try again."
            : message,
      },
      { status }
    );
  }
}

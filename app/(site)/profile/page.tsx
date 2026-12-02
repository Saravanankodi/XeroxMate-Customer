import { Suspense } from "react";

import { ProfileLoader } from "@/components/profile/ProfileLoader";

function ProfileFallback() {
  return (
    <div className="flex flex-1 flex-col bg-[#f8f8fd]">
      <main className="mx-auto w-full max-w-screen flex-1 p-4 sm:px-5 sm:pb-6 sm:pt-3 lg:px-8">
        <div className="space-y-5">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[0.82fr_1.18fr]">
            <div className="space-y-5">
              <div className="h-80 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-56 animate-pulse rounded-2xl bg-slate-100" />
            </div>
            <div className="space-y-5">
              <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-96 animate-pulse rounded-2xl bg-slate-100" />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfileFallback />}>
      <ProfileLoader />
    </Suspense>
  );
}

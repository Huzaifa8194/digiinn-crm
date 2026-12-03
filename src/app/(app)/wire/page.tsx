import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getWire } from "@/lib/data/wire";
import { Wire } from "@/components/wire";
import "./wire.css";

export const metadata = { title: "The Wire" };

export default async function WirePage() {
  const user = await requireUser();
  requireCan(user, "wire");
  const data = await getWire();
  return (
    <>
      <div className="page-head">
        <h1>The Wire</h1>
        <p className="sub">
          Every account is one strand, Signal to Renew. Drag the scrubber to replay {data.quarter}; every figure re-scores to that day.
        </p>
      </div>
      <Wire data={data} />
    </>
  );
}

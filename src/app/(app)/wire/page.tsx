import { requireUser } from "@/lib/auth/session";
import { requireCan } from "@/lib/auth/rbac";
import { getWire } from "@/lib/data/wire";
import { Wire } from "@/components/wire";
import { PageGuide } from "@/components/help";
import { Illo } from "@/components/illustrations";
import "./wire.css";

export const metadata = { title: "Big picture" };

export default async function WirePage() {
  const user = await requireUser();
  requireCan(user, "wire");
  const data = await getWire();
  return (
    <>
      <div className="page-head">
        <h1>Big picture</h1>
        <p className="sub">
          Every client on one screen (The Wire), from first contact to renewal. Drag the slider to replay {data.quarter}; every figure
          updates to that day.
        </p>
      </div>
      <PageGuide
        id="wire"
        title="How to read the big picture"
        art={<Illo name="wire" size={150} />}
        lead="Every client is one coloured line. Lines move right as work progresses: from first contact to renewal. A line that fades to red has gone quiet."
        points={[
          "Thicker lines are bigger jobs; the colour tells you the type of service.",
          "The gold bar is the handover: signed work waits there until delivery accepts it.",
          "Point at any line to see who looks after it and what happens next; click it to open the client.",
          "Press Play the quarter to watch the last three months unfold, day by day.",
        ]}
      />
      <Wire data={data} />
    </>
  );
}

import CampaignHistory from "./campaign-history";
import HeroArt from "./hero-art";
import MailStatus from "./mail-status";
import UploadPanel from "./upload-panel";

const JOURNEY = [
  { when: "Now", title: "Invitations go out", body: "Each creator gets their standard fee, the deliverables and the posting deadline, with one simple question." },
  {
    when: "Replies",
    title: "Negotiated within your limits",
    body: "Fees up to each creator’s approved maximum are agreed. Above it, Glowleaf raises its offer step by step, then offers the maximum once. Exclusivity or paid-ad requests come to you as ESCALATION [INV-…].",
  },
  { when: "+45 min", title: "One gentle reminder", body: "Only to creators who haven’t replied yet." },
  { when: "≤ 2 h", title: "One report", body: "Creator outreach summary, a line for every invitation. Sooner if everyone has answered." },
];

export default function Home() {
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow rise" style={{ ["--d" as string]: "0ms" }}>
            Creator outreach, handled
          </p>
          <h1 id="hero-title" className="display rise" style={{ ["--d" as string]: "80ms" }}>
            Every creator,
            <br />
            <em>accounted for.</em>
          </h1>
          <p className="lede rise" style={{ ["--d" as string]: "160ms" }}>
            Upload one roster and step away. Each creator is invited at their own standard fee, every reply is read and negotiated step by step within that
            creator&rsquo;s approved limit, and you receive one report within two hours.
          </p>
          <ul className="hero-facts rise" style={{ ["--d" as string]: "240ms" }} aria-label="Guarantees">
            <li>
              <span className="fact-num">01</span> Standard fee first
            </li>
            <li>
              <span className="fact-num">02</span> Never above your limit
            </li>
            <li>
              <span className="fact-num">03</span> One report, ≤ 2 h
            </li>
          </ul>
        </div>
        <HeroArt />
      </section>

      <section className="workbench" aria-label="Start a campaign">
        <div className="rise" style={{ ["--d" as string]: "320ms" }}>
          <UploadPanel />
        </div>
        <aside className="journey rise" style={{ ["--d" as string]: "400ms" }} aria-labelledby="what-happens">
          <h2 id="what-happens" className="journey-title">
            What happens <em>next</em>
          </h2>
          <ol className="journey-list">
            {JOURNEY.map((s) => (
              <li key={s.when}>
                <span className="node" aria-hidden="true" />
                <span className="journey-when">{s.when}</span>
                <span className="journey-name">{s.title}</span>
                <span className="journey-body">{s.body}</span>
              </li>
            ))}
          </ol>
          <MailStatus />
        </aside>
      </section>

      <CampaignHistory />
    </>
  );
}

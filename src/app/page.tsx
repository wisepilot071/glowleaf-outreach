import MailStatus from "./mail-status";
import UploadPanel from "./upload-panel";

export default function Home() {
  return (
    <>
      <h1>Lock a campaign&rsquo;s creators in one upload.</h1>
      <p className="lede">
        Upload the roster and step away. Every creator is emailed their standard fee, replies are read and answered within each creator&rsquo;s approved limit, and you
        get one report within two hours.
      </p>
      <div className="grid-upload">
        <UploadPanel />
        <aside className="surface pad" aria-labelledby="what-happens">
          <h2 id="what-happens">What happens next</h2>
          <ol className="steps">
            <li>
              <span className="when">Now</span>
              <span>Each creator gets the standard fee, deliverables and posting deadline, with one question: can you confirm?</span>
            </li>
            <li>
              <span className="when">Replies</span>
              <span>
                Fees up to the approved maximum are agreed. Above it, the maximum is offered once. Exclusivity or paid-ad requests come to you as{" "}
                <span className="mono">ESCALATION [INV-…]</span>.
              </span>
            </li>
            <li>
              <span className="when">+45 min</span>
              <span>One reminder to anyone who hasn&rsquo;t replied.</span>
            </li>
            <li>
              <span className="when">≤ 2 h</span>
              <span>
                One email, <span className="mono">Creator outreach summary</span>, with a line for every invitation. Sooner if everyone has answered.
              </span>
            </li>
          </ol>
          <MailStatus />
        </aside>
      </div>
    </>
  );
}

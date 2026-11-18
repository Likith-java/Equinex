import { useRef } from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import PublicHeader from "../Components/PublicHeader";
import EquinexAnimatedBackground from "../Components/EquinexAnimatedBackground";
import Logo from "../Components/Logo";
import "./Collaborators.css";

gsap.registerPlugin(useGSAP);

const collaboratorPlaceholders = ["01", "02", "03"];

function Collaboration() {
  const pageRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useGSAP(() => {
    if (reduceMotion || !pageRef.current) return;

    gsap.fromTo(
      ".collaborators-reveal",
      { opacity: 0.8, y: 18 },
      {
        opacity: 1,
        y: 0,
        duration: 0.62,
        stagger: 0.1,
        ease: "power2.out",
      }
    );
  }, { scope: pageRef, dependencies: [reduceMotion], revertOnUpdate: true });

  return (
    <div className="collaborators-page" ref={pageRef}>
      <EquinexAnimatedBackground />
      <PublicHeader />
      <main>
        <section className="collaborators-hero">
          <h1>Collaboration</h1>
          <p>
            This page introduces the people behind Equinex and the shared work of
            building a clearer stock-market analysis and trading experience.
          </p>
          <p className="collaborators-source-note">
            Verified team names, photographs, roles, responsibilities and biographies
            are not documented in the project yet. Complete the editable placeholders
            below with approved details.
          </p>
        </section>

        <section className="founder-section collaborators-reveal" aria-labelledby="founder-heading">
          <div className="collaborators-section-heading">
            <span>TEAM PROFILES</span>
            <h2 id="founder-heading">People behind Equinex</h2>
            <p>Replace, remove or add cards to match the verified project team.</p>
          </div>
          <div className="founder-grid">
            {collaboratorPlaceholders.map((number) => (
              <article className="founder-card" key={number}>
                <div className="founder-avatar" role="img" aria-label="Team member photo placeholder">
                  <span>PHOTO</span>
                  <small>ADD APPROVED IMAGE</small>
                </div>
                <div className="founder-card-copy">
                  <span className="founder-number">TEAM MEMBER PROFILE {number}</span>
                  <h3>[Name — add verified details]</h3>
                  <p className="founder-role">[Role — confirm with team member]</p>
                  <dl>
                    <div>
                      <dt>Role &amp; responsibilities</dt>
                      <dd>[Add verified responsibilities]</dd>
                    </div>
                    <div>
                      <dt>Contribution</dt>
                      <dd>[Add verified project contributions]</dd>
                    </div>
                    <div>
                      <dt>Introduction</dt>
                      <dd>[Add a short, approved introduction]</dd>
                    </div>
                  </dl>
                </div>
              </article>
            ))}
          </div>
          <p className="founder-edit-note">
            These are editable placeholders only—not a claim about the number or identity of Equinex team members.
          </p>
        </section>

        <section className="founder-vision collaborators-reveal">
          <div className="collaborators-section-heading">
            <span>HOW WE WORK</span>
            <h2>Working together to build Equinex.</h2>
            <p>
              The team’s working process is not documented yet. Add the approved
              details on how members coordinate, review work and share responsibilities.
            </p>
          </div>
          <div className="founder-goals">
            <div><span>01</span><p>[Describe the team’s verified collaboration approach.]</p></div>
            <div><span>02</span><p>[Add approved details about reviews and shared decisions.]</p></div>
            <div><span>03</span><p>[Explain how responsibilities are coordinated across the project.]</p></div>
          </div>
        </section>

        <section className="founder-vision collaborators-reveal">
          <div className="collaborators-section-heading">
            <span>PROJECT DIRECTION</span>
            <h2>Our shared vision for Equinex.</h2>
            <p>
              These goals reflect Equinex’s existing product direction rather than
              personal statements from individual team members.
            </p>
          </div>
          <div className="founder-goals">
            <div><span>01</span><p>Make market information easier to explore.</p></div>
            <div><span>02</span><p>Build approachable tools for independent research.</p></div>
            <div><span>03</span><p>Grow the platform with reliable data and thoughtful design.</p></div>
          </div>
        </section>
      </main>
      <footer className="collaborators-footer">
        <Link to="/" aria-label="Equinex home"><Logo size="small" /></Link>
        <span>Team details are editable placeholders until verified.</span>
        <Link to="/about">About <span aria-hidden="true">↗</span></Link>
      </footer>
    </div>
  );
}

export default Collaboration;

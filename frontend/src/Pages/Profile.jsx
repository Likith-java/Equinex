import { useState } from "react";
import { Link } from "react-router-dom";
import "./Profile.css";
import "./Extrastyle.css";
import { getCurrentUser, updateCurrentUser } from "../utils/auth";

// "Member since" comes from the date the account was created.
const formatMemberSince = (iso) =>
  new Date(iso || Date.now()).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });

function Profile() {
  // The logged-in account is the single source of truth.
  const [user] = useState(getCurrentUser);

  // Personal information
  const [name, setName] = useState(user?.fullName || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [dob, setDob] = useState(user?.dob || "");
  const [gender, setGender] = useState(user?.gender || "");
  const [city, setCity] = useState(user?.city || "");

  // Investor profile
  const [experience, setExperience] = useState(user?.experience || "Beginner");
  const [risk, setRisk] = useState(user?.risk || "Moderate");
  const [horizon, setHorizon] = useState(user?.horizon || "Medium term");
  const [exchange, setExchange] = useState(user?.exchange || "NSE");

  const memberSince = formatMemberSince(user?.createdAt);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const handleSave = () => {
    const result = updateCurrentUser({
      fullName: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      dob,
      gender,
      city: city.trim(),
      experience,
      risk,
      horizon,
      exchange,
    });

    if (!result.ok) {
      setError(result.error);
      setSaved(false);
      return;
    }

    // The navbar listens for the account change and updates the name/avatar.
    setError("");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  };

  return (
    <main className="profile-page">
      <section className="profile-heading">
        <div>
          <div className="profile-eyebrow">
            <span className="profile-status-dot" />
            ACCOUNT WORKSPACE
          </div>
          <h1>My Profile</h1>
          <p>Your personal details and investor preferences.</p>
        </div>
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
      >
        <div className="profile-layout">
          {/* ---------- Personal information ---------- */}
          <section className="profile-card">
            <div className="profile-card-heading">
              <div className="profile-avatar">
                {name.trim().charAt(0).toUpperCase() || "?"}
              </div>

              <div className="profile-identity">
                <span className="profile-label">ANALYST PROFILE</span>
                <h2>{name.trim() || "Your Name"}</h2>
                <p>{email}</p>
              </div>

              <span className="profile-account-tag">USER</span>
            </div>

            <div className="profile-divider" />

            <div className="profile-section-heading">
              <div>
                <h3>Personal information</h3>
                <p>These details appear across your workspace.</p>
              </div>
            </div>

            <div className="profile-form">
              <div className="profile-field">
                <label htmlFor="profile-name">Full name</label>
                <input
                  id="profile-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </div>

              <div className="profile-field">
                <label htmlFor="profile-email">Email address</label>
                <input
                  id="profile-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div className="profile-field-row">
                <div className="profile-field">
                  <label htmlFor="profile-phone">Phone number</label>
                  <input
                    id="profile-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="Add your phone number"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-city">City</label>
                  <input
                    id="profile-city"
                    type="text"
                    autoComplete="address-level2"
                    placeholder="e.g. Bengaluru"
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                  />
                </div>
              </div>

              <div className="profile-field-row">
                <div className="profile-field">
                  <label htmlFor="profile-dob">Date of birth</label>
                  <input
                    id="profile-dob"
                    type="date"
                    value={dob}
                    onChange={(event) => setDob(event.target.value)}
                  />
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-gender">Gender</label>
                  <select
                    id="profile-gender"
                    value={gender}
                    onChange={(event) => setGender(event.target.value)}
                  >
                    <option value="">Select gender</option>
                    <option>Female</option>
                    <option>Male</option>
                    <option>Non-binary</option>
                    <option>Prefer not to say</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ---------- Investor profile ---------- */}
          <section className="settings-card">
            <div className="account-stats">
              <div className="account-stat">
                <span>Member since</span>
                <strong>{memberSince}</strong>
              </div>
              <div className="account-stat">
                <span>Risk profile</span>
                <strong>{risk}</strong>
              </div>
              <div className="account-stat">
                <span>Primary market</span>
                <strong>{exchange}</strong>
              </div>
            </div>

            <div className="profile-section-heading">
              <div>
                <span className="profile-label">INVESTOR PROFILE</span>
                <h2>Investment preferences</h2>
                <p>Used to describe how you like to research stocks.</p>
              </div>
            </div>

            <div className="profile-form">
              <div className="profile-field-row">
                <div className="profile-field">
                  <label htmlFor="profile-experience">Experience level</label>
                  <select
                    id="profile-experience"
                    value={experience}
                    onChange={(event) => setExperience(event.target.value)}
                  >
                    <option>Beginner</option>
                    <option>Intermediate</option>
                    <option>Advanced</option>
                  </select>
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-risk">Risk appetite</label>
                  <select
                    id="profile-risk"
                    value={risk}
                    onChange={(event) => setRisk(event.target.value)}
                  >
                    <option>Conservative</option>
                    <option>Moderate</option>
                    <option>Aggressive</option>
                  </select>
                </div>
              </div>

              <div className="profile-field-row">
                <div className="profile-field">
                  <label htmlFor="profile-horizon">Investment horizon</label>
                  <select
                    id="profile-horizon"
                    value={horizon}
                    onChange={(event) => setHorizon(event.target.value)}
                  >
                    <option>Short term</option>
                    <option>Medium term</option>
                    <option>Long term</option>
                  </select>
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-exchange">Preferred exchange</label>
                  <select
                    id="profile-exchange"
                    value={exchange}
                    onChange={(event) => setExchange(event.target.value)}
                  >
                    <option>NSE</option>
                    <option>BSE</option>
                  </select>
                </div>
              </div>

              <div className="settings-divider" />

              <div className="profile-link-row">
                <div>
                  <strong>Theme, notifications &amp; security</strong>
                  <p>Manage these in Settings.</p>
                </div>
                <Link to="/settings" className="secondary-button">
                  Open Settings ↗
                </Link>
              </div>
            </div>
          </section>
        </div>

        <div style={{ margin: "22px 0 0" }}>
          <div>
            <button type="submit" className="save-button">
              Save changes <span aria-hidden="true">↗</span>
            </button>

            {error && (
              <div className="save-message" role="alert" style={{ color: "#ff8f8f" }}>
                {error}
              </div>
            )}

            {saved && (
              <div className="save-message" role="status">
                ✓ Your profile has been saved.
              </div>
            )}
          </div>
        </div>
      </form>
    </main>
  );
}

export default Profile;

import { useState } from "react";
import { Link } from "react-router-dom";
import "./Profile.css";
import "./Extrastyle.css";
import {
  USERNAME_HINT,
  getCurrentUser,
  updateCurrentUser,
  validateUsername,
} from "../utils/auth";

// "Member since" comes from the date the account was created.
const formatMemberSince = (iso) =>
  new Date(iso || Date.now()).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function Profile() {
  // The logged-in account is the single source of truth.
  const [user] = useState(getCurrentUser);

  // Personal information
  const [name, setName] = useState(user?.fullName || "");
  const [username, setUsername] = useState(user?.username || "");
  // Once a username exists it is permanent (shown locked, like email and phone).
  const [lockedUsername, setLockedUsername] = useState(user?.username || "");
  // Email and phone number are permanent - shown read-only, never editable.
  const email = user?.email || "";
  const phone = user?.phone || "";
  const [dob, setDob] = useState(user?.dob || "");
  const [gender, setGender] = useState(user?.gender || "");
  const [city, setCity] = useState(user?.city || "");

  // Investor profile
  const [experience, setExperience] = useState(user?.experience || "Beginner");
  const [horizon, setHorizon] = useState(user?.horizon || "Medium term");

  const memberSince = formatMemberSince(user?.createdAt);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

      const handleSave = async () => {
    // Accounts made before usernames existed may still have none.
    if (!lockedUsername && username.trim()) {
      const usernameProblem = validateUsername(username);
      if (usernameProblem) {
        setError(usernameProblem);
        setSaved(false);
        return;
      }
    }

        const result = await updateCurrentUser({
      fullName: name.trim(),
      ...(!lockedUsername && username.trim() ? { username: username.trim() } : {}),
      dob,
      gender,
      city: city.trim(),
      experience,
      horizon,
    });

    if (!result.ok) {
      setError(result.error);
      setSaved(false);
      return;
    }

    // The navbar listens for the account change and updates the name/avatar.
    if (!lockedUsername && username.trim()) setLockedUsername(username.trim());
    setError("");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  };

  return (
    <main className="profile-page">
      <section className="profile-heading">
        <div>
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

              {lockedUsername ? (
                <div className="profile-field">
                  <span className="profile-field-label">Username</span>
                  <div className="profile-locked" aria-label="Username (cannot be changed)">
                    <span className="profile-locked-value">{lockedUsername}</span>
                    <LockIcon />
                  </div>
                  <small className="profile-field-note">Permanent - cannot be changed.</small>
                </div>
              ) : (
                <div className="profile-field">
                  <label htmlFor="profile-username">Username</label>
                  <input
                    id="profile-username"
                    type="text"
                    autoComplete="username"
                    maxLength={20}
                    placeholder="Choose a unique username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                  <small className="profile-field-note">
                    {USERNAME_HINT} Once saved, it cannot be changed.
                  </small>
                </div>
              )}

              <div className="profile-field-row">
                <div className="profile-field">
                  <span className="profile-field-label">Email address</span>
                  <div className="profile-locked" aria-label="Email address (cannot be changed)">
                    <span className="profile-locked-value">{email}</span>
                    <LockIcon />
                  </div>
                  <small className="profile-field-note">Permanent - cannot be changed.</small>
                </div>

                <div className="profile-field">
                  <span className="profile-field-label">Phone number</span>
                  <div className="profile-locked" aria-label="Phone number (cannot be changed)">
                    <span className="profile-locked-value">{phone || "Not provided"}</span>
                    <LockIcon />
                  </div>
                  <small className="profile-field-note">Permanent - cannot be changed.</small>
                </div>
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
              </div>

              <div className="settings-divider" />

              <div className="profile-link-row">
                <div>
                  <strong>Notifications &amp; security</strong>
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

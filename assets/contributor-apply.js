/* ALBUKHR Contributor Form One — Mainnet pre-invitation application.
 * A successful submission is one-time per latest application status.
 * Applicant status is restored with an opaque, random token; no email or wallet
 * is written to browser storage. Pi authentication remains deferred to invite.
 */
(function (window, document) {
  "use strict";

  const API_BASE = "https://albukhr-api.onrender.com";
  const PRIVACY_VERSION = "contributor_application_privacy_v2";
  const STATUS_TOKEN_KEY = "albukhr.contributor.form-one.status.v1";
  const MIN_TEXT = 50;
  const $ = (id) => document.getElementById(id);
  let submitInFlight = false;
  let statusCheckInFlight = false;

  function status(message, isError) {
    const node = $("applicationStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("error", Boolean(isError));
  }

  function selectedAreas() {
    return Array.from(document.querySelectorAll('input[name="areas"]:checked')).map((el) => el.value);
  }

  function normalizeWalletAddress(value) {
    return String(value || "").trim().toUpperCase();
  }

  function normalizePhoneNumber(value) {
    return String(value || "").trim().replace(/[\s().-]/g, "");
  }

  function validateForm() {
    const fullName = $("fullName").value.trim();
    const email = $("contactEmail").value.trim().toLowerCase();
    const phoneNumber = normalizePhoneNumber($("phoneNumber").value);
    const walletAddress = normalizeWalletAddress($("piWalletAddress").value);
    const country = $("country").value.trim();
    const stateRegion = $("stateRegion").value.trim();
    const localGovernmentDistrict = $("localGovernmentDistrict").value.trim();
    const cityTown = $("cityTown").value.trim();
    const areaNeighborhood = $("areaNeighborhood").value.trim();
    const occupation = $("occupation").value.trim();
    const primaryExpertise = $("primaryExpertise").value.trim();
    const experience = $("experienceSummary").value.trim();
    const statement = $("contributionStatement").value.trim();
    const areas = selectedAreas();

    if (fullName.length < 2 || fullName.length > 120) throw new Error("Enter a valid full name (2–120 characters).");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("Enter a valid contact email address.");
    if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw new Error("Enter your phone number with country code in international format, e.g. +2348012345678.");
    if (!/^G[A-Z2-7]{55}$/.test(walletAddress)) throw new Error("Enter a valid 56-character Pi Mainnet public wallet address beginning with G.");
    if (country.length < 2 || country.length > 100) throw new Error("Enter your country of residence.");
    if (stateRegion.length < 2 || stateRegion.length > 120) throw new Error("Enter your State, Province or Region.");
    if (localGovernmentDistrict.length < 2 || localGovernmentDistrict.length > 120) throw new Error("Enter your Local Government Area, District or equivalent.");
    if (cityTown.length < 2 || cityTown.length > 120) throw new Error("Enter your City or Town.");
    if (areaNeighborhood.length < 2 || areaNeighborhood.length > 160) throw new Error("Enter your Area or Neighborhood.");
    if (occupation.length < 2 || occupation.length > 120) throw new Error("Enter your current occupation or role.");
    if (primaryExpertise.length < 2 || primaryExpertise.length > 120) throw new Error("Enter your primary expertise.");
    if (areas.length < 1 || areas.length > 5) throw new Error("Choose between 1 and 5 contribution areas.");
    if (experience.length < MIN_TEXT || experience.length > 2000) throw new Error("Relevant experience must be 50–2,000 characters.");
    if (statement.length < MIN_TEXT || statement.length > 2000) throw new Error("Your contribution statement must be 50–2,000 characters.");
    if (!$("privacyConsent").checked) throw new Error("Read and accept the application privacy notice before submitting.");

    return {
      full_name: fullName,
      contact_email: email,
      phone_number: phoneNumber,
      pi_wallet_address: walletAddress,
      country,
      state_region: stateRegion,
      local_government_district: localGovernmentDistrict,
      city_town: cityTown,
      area_neighborhood: areaNeighborhood,
      occupation,
      primary_expertise: primaryExpertise,
      contribution_areas: areas,
      experience_summary: experience,
      contribution_statement: statement,
      privacy_version: PRIVACY_VERSION,
      privacy_consent: true
    };
  }

  function setFormVisible(visible) {
    const form = $("applicationForm");
    if (!form) return;
    form.classList.toggle("hidden", !visible);
    form.classList.toggle("submitted", !visible);
    if (visible) {
      form.querySelectorAll("input, textarea, button, select").forEach((field) => { field.disabled = false; });
      const button = $("submitApplicationButton");
      if (button) {
        button.disabled = false;
        button.innerHTML = 'Submit Contributor Application <span>↗</span>';
      }
    }
  }

  function saveStatusToken(token) {
    if (!/^[0-9a-f]{64}$/.test(String(token || ""))) return false;
    try {
      window.localStorage.setItem(STATUS_TOKEN_KEY, token);
      return true;
    } catch (_) {
      return false;
    }
  }

  function readStatusToken() {
    try { return window.localStorage.getItem(STATUS_TOKEN_KEY) || ""; }
    catch (_) { return ""; }
  }

  function removeStatusToken() {
    try { window.localStorage.removeItem(STATUS_TOKEN_KEY); } catch (_) { /* storage may be unavailable */ }
  }

  function statusLabel(value) {
    return String(value || "submitted").replaceAll("_", " ").toUpperCase();
  }

  function renderApplication(app) {
    if (!app?.application_ref) throw new Error("The ALBUKHR server did not return an application reference.");
    const state = String(app.status || "submitted").toLowerCase();
    const rejected = state === "rejected";
    $("resultTitle").textContent = rejected ? "Previous application rejected" : "Application already received";
    $("resultMessage").textContent = app.applicant_status_message || (rejected
      ? "Your previous application was rejected. You may submit a new application."
      : "Your application has been received. A new application cannot be submitted unless the latest application is rejected.");
    $("resultReference").textContent = app.application_ref;
    $("resultState").textContent = statusLabel(state);
    $("applicationResult").classList.remove("hidden");
  }

  function showStatusGate(message, showRetry) {
    const gate = $("applicationGate");
    if (!gate) return;
    gate.classList.remove("hidden");
    $("applicationGateMessage").textContent = message;
    $("retryStatusCheckButton").classList.toggle("hidden", !showRetry);
  }

  function hideStatusGate() {
    const gate = $("applicationGate");
    if (gate) gate.classList.add("hidden");
  }

  async function postJson(path, body) {
    const response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error"
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success !== true || String(result?.network || "").toLowerCase() !== "mainnet") {
      const error = new Error(result?.error || `ALBUKHR request failed (${response.status}).`);
      error.httpStatus = response.status;
      throw error;
    }
    return result;
  }

  function applyRestoredStatus(app, token) {
    if (token) saveStatusToken(token);
    renderApplication(app);
    const rejected = String(app?.status || "").toLowerCase() === "rejected";
    hideStatusGate();
    setFormVisible(rejected);
    if (rejected) {
      status("Your latest application was rejected. You may now submit a new application.");
    } else {
      status("Your application is already on record. The form is locked until the latest application is rejected.");
    }
  }

  async function restoreFromSavedToken() {
    if (statusCheckInFlight) return;
    statusCheckInFlight = true;
    const token = readStatusToken();
    if (!token) {
      statusCheckInFlight = false;
      hideStatusGate();
      setFormVisible(true);
      return;
    }

    setFormVisible(false);
    showStatusGate("Checking your previous Contributor application status…", false);
    try {
      const result = await postJson("/api/contributor/application/lookup", { status_lookup_token: token });
      const app = result.data?.application;
      if (!app) throw new Error("The application status response was incomplete.");
      applyRestoredStatus(app, token);
    } catch (error) {
      if (error.httpStatus === 404 || error.httpStatus === 400) {
        removeStatusToken();
        hideStatusGate();
        setFormVisible(true);
        status("Saved status could not be restored. Applicants who have already applied can use ‘Already submitted? Restore application status’ below.", true);
      } else {
        showStatusGate("We could not verify your application status. The form remains locked to prevent duplicate submission. Check your connection and retry.", true);
      }
    } finally {
      statusCheckInFlight = false;
    }
  }

  async function restoreByContactPair() {
    const button = $("restoreApplicationButton");
    const email = String($("restoreEmail")?.value || "").trim().toLowerCase();
    const wallet = normalizeWalletAddress($("restoreWallet")?.value);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status("Enter the contact email used in your application.", true); return; }
    if (!/^G[A-Z2-7]{55}$/.test(wallet)) { status("Enter the 56-character public Pi Mainnet wallet address used in your application.", true); return; }
    try {
      button.disabled = true;
      status("Checking your previous application…");
      const result = await postJson("/api/contributor/application/restore", {
        contact_email: email,
        pi_wallet_address: wallet
      });
      const app = result.data?.application;
      if (!app) throw new Error("The application status response was incomplete.");
      if (!saveStatusToken(result.status_lookup_token)) {
        throw new Error("Application status was found, but this browser could not securely save the restoration token. Enable browser site storage and try again.");
      }
      applyRestoredStatus(app, result.status_lookup_token);
      const panel = $("restoreApplicationPanel");
      if (panel) panel.open = false;
    } catch (error) {
      status(error?.message || "Application status could not be restored.", true);
    } finally {
      button.disabled = false;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitInFlight) return;
    const button = $("submitApplicationButton");
    if (!button) return;

    try {
      submitInFlight = true;
      button.disabled = true;
      status("Validating your Contributor application…");
      const payload = validateForm();
      status("Submitting your application securely to ALBUKHR Mainnet…");
      const result = await postJson("/api/contributor/applications", payload);
      const app = result.data?.application || result.application || null;
      renderApplication(app);
      if (result.status_lookup_token) saveStatusToken(result.status_lookup_token);
      setFormVisible(false);
      status("Application submitted successfully. Its status will remain available after refresh. A new application is permitted only after rejection.");
    } catch (error) {
      console.error("[ALBUKHR CONTRIBUTOR APPLICATION]", error);
      status(error?.message || "Application could not be submitted.", true);
      button.disabled = false;
    } finally {
      submitInFlight = false;
    }
  }

  document.querySelectorAll('input[name="areas"]').forEach((el) => {
    el.addEventListener("change", () => {
      const selected = selectedAreas();
      if (selected.length > 5) {
        el.checked = false;
        status("Choose no more than five contribution areas.", true);
      } else if (selected.length) status("");
    });
  });

  const phoneInput = $("phoneNumber");
  phoneInput?.addEventListener("blur", () => { phoneInput.value = normalizePhoneNumber(phoneInput.value); });
  $("applicationForm")?.addEventListener("submit", handleSubmit);
  $("restoreApplicationButton")?.addEventListener("click", restoreByContactPair);
  $("retryStatusCheckButton")?.addEventListener("click", restoreFromSavedToken);

  // Hide the form before any status request. It is shown only after the saved
  // status is checked or no token exists. The server independently blocks repeats.
  setFormVisible(false);
  restoreFromSavedToken();
})(window, document);

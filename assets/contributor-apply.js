/* ALBUKHR Contributor Form One — pre-invitation application. Mainnet only.
 * Pi authentication is deliberately NOT requested on this page.
 * The applicant supplies a public Pi Mainnet wallet address for Admin migration
 * review. The same wallet is verified from Pi /v2/me only when a one-time
 * invitation is later opened inside Pi Browser.
 */
(function (window, document) {
  "use strict";

  const API_BASE = "https://albukhr-api.onrender.com";
  const PRIVACY_VERSION = "contributor_application_privacy_v1";
  const MIN_TEXT = 50;
  const $ = (id) => document.getElementById(id);
  let submitInFlight = false;

  function status(message, isError) {
    const node = $("applicationStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("error", Boolean(isError));
  }

  function selectedAreas() {
    return Array.from(document.querySelectorAll('input[name="areas"]:checked'))
      .map((el) => el.value);
  }

  function normalizeWalletAddress(value) {
    return String(value || "").trim().toUpperCase();
  }

  function validateForm() {
    const fullName = $("fullName").value.trim();
    const email = $("contactEmail").value.trim().toLowerCase();
    const walletAddress = normalizeWalletAddress($("piWalletAddress").value);
    const country = $("country").value.trim();
    const occupation = $("occupation").value.trim();
    const primaryExpertise = $("primaryExpertise").value.trim();
    const experience = $("experienceSummary").value.trim();
    const statement = $("contributionStatement").value.trim();
    const areas = selectedAreas();

    if (fullName.length < 2 || fullName.length > 120) {
      throw new Error("Enter a valid full name (2–120 characters).");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new Error("Enter a valid contact email address.");
    }
    // Pi Mainnet public account addresses are Stellar-style G... base32 keys.
    if (!/^G[A-Z2-7]{55}$/.test(walletAddress)) {
      throw new Error("Enter a valid 56-character Pi Mainnet public wallet address beginning with G.");
    }
    if (country.length < 2 || country.length > 100) throw new Error("Enter your country.");
    if (occupation.length < 2 || occupation.length > 120) throw new Error("Enter your current occupation or role.");
    if (primaryExpertise.length < 2 || primaryExpertise.length > 120) throw new Error("Enter your primary expertise.");
    if (areas.length < 1 || areas.length > 5) throw new Error("Choose between 1 and 5 contribution areas.");
    if (experience.length < MIN_TEXT || experience.length > 2000) {
      throw new Error("Relevant experience must be 50–2,000 characters.");
    }
    if (statement.length < MIN_TEXT || statement.length > 2000) {
      throw new Error("Your contribution statement must be 50–2,000 characters.");
    }
    if (!$("privacyConsent").checked) {
      throw new Error("Read and accept the application privacy notice before submitting.");
    }

    return {
      full_name: fullName,
      contact_email: email,
      pi_wallet_address: walletAddress,
      country,
      occupation,
      primary_expertise: primaryExpertise,
      contribution_areas: areas,
      experience_summary: experience,
      contribution_statement: statement,
      privacy_version: PRIVACY_VERSION,
      privacy_consent: true
    };
  }

  function renderApplication(app) {
    if (!app?.application_ref) {
      throw new Error("The ALBUKHR server did not return an application reference.");
    }
    const state = String(app.status || "submitted").toLowerCase();
    $("resultTitle").textContent = "Application received";
    $("resultMessage").textContent = app.applicant_status_message ||
      "Your application has been received. ALBUKHR will review your information and wallet migration status before deciding whether to issue an invitation.";
    $("resultReference").textContent = app.application_ref;
    $("resultState").textContent = state.replaceAll("_", " ").toUpperCase();
    $("applicationResult").classList.remove("hidden");
    $("applicationForm").classList.add("submitted");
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
      const response = await fetch(`${API_BASE}/api/contributor/applications`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        credentials: "omit",
        cache: "no-store",
        redirect: "error"
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true || String(result?.network || "").toLowerCase() !== "mainnet") {
        throw new Error(result?.error || `ALBUKHR application request failed (${response.status}).`);
      }

      const app = result.data?.application || result.application || null;
      renderApplication(app);
      status("Application submitted successfully. Await Admin review.");
      button.textContent = "Application Submitted";
      $("applicationForm").querySelectorAll("input, textarea, button").forEach((field) => {
        field.disabled = true;
      });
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
      } else if (selected.length) {
        status("");
      }
    });
  });

  $("applicationForm")?.addEventListener("submit", handleSubmit);
})(window, document);

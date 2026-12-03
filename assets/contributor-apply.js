/* ALBUKHR Contributor Form One — Mainnet only.
 * Pi SDK is initialized at page load. Pi.authenticate is invoked directly from
 * the user's click handler after initialization, preserving the Pi Browser flow.
 * No browser storage is used; the Pi access token remains memory-only.
 */
(function (window, document) {
  "use strict";

  const API_BASE = "https://albukhr-api.onrender.com";
  const PI_SDK_URL = "https://sdk.minepi.com/pi-sdk.js";
  const PRIVACY_VERSION = "contributor_application_privacy_v1";
  const MIN_TEXT = 50;
  const $ = (id) => document.getElementById(id);

  let piAccessToken = null;
  let piUsername = null;
  let piSdkReady = false;
  let piSdkInitializing = false;
  let piSdkInitPromise = null;
  let authenticationInFlight = false;
  let submitInFlight = false;

  function status(message, isError) {
    const node = $("applicationStatus");
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("error", Boolean(isError));
  }

  function setIdentity(connected, username) {
    const state = $("identityState");
    const help = $("identityHelp");
    const button = $("connectPiButton");

    if (state) {
      state.textContent = connected
        ? `Pi identity connected${username ? ` · @${username}` : ""}`
        : "Pi identity not connected";
    }
    if (help) {
      help.textContent = connected
        ? "ALBUKHR has verified your Pi Mainnet identity through its trusted API."
        : "Open this page inside Pi Browser, then connect your Mainnet Pi account.";
    }
    if (button && !piSdkInitializing && !authenticationInFlight) {
      button.textContent = connected ? "Reconnect Pi" : (piSdkReady ? "Connect Pi" : "Retry Pi SDK");
      button.disabled = false;
    }
    const checkButton = $("checkStatusButton");
    if (checkButton) checkButton.disabled = !connected;
  }

  function updateConnectionControls() {
    const button = $("connectPiButton");
    if (!button) return;
    button.disabled = piSdkInitializing || authenticationInFlight;
    if (piSdkInitializing) button.textContent = "Preparing Pi…";
    else if (authenticationInFlight) button.textContent = "Connecting…";
    else if (piAccessToken) button.textContent = "Reconnect Pi";
    else if (piSdkReady) button.textContent = "Connect Pi";
    else button.textContent = "Retry Pi SDK";
  }

  function errorMessage(error, fallback) {
    const message = String(error?.message || error || "").trim();
    return message || fallback;
  }

  function isPiSdkAvailable() {
    return Boolean(
      window.Pi &&
      typeof window.Pi.init === "function" &&
      typeof window.Pi.authenticate === "function"
    );
  }

  function loadPiSdkScript() {
    return new Promise((resolve, reject) => {
      if (isPiSdkAvailable()) {
        resolve();
        return;
      }

      if (!document.head || typeof document.createElement !== "function") {
        reject(new Error("Pi SDK could not be loaded. Refresh this page inside Pi Browser and try again."));
        return;
      }

      const script = document.createElement("script");
      script.src = PI_SDK_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Pi SDK download failed. Check your connection in Pi Browser and retry."));
      document.head.appendChild(script);
    });
  }

  async function initializePiSdk(allowReload) {
    if (piSdkReady) return true;
    if (piSdkInitPromise) return piSdkInitPromise;

    piSdkInitializing = true;
    updateConnectionControls();
    const help = $("identityHelp");
    if (help) help.textContent = "Preparing the Pi Mainnet sign-in service…";

    piSdkInitPromise = (async () => {
      if (!isPiSdkAvailable()) {
        if (!allowReload) {
          throw new Error("Pi SDK did not load. Tap Retry Pi SDK to try loading it again.");
        }
        await loadPiSdkScript();
      }

      if (!isPiSdkAvailable()) {
        throw new Error("Pi SDK is unavailable. Open this page inside the official Pi Browser and retry.");
      }

      // This is a production/Mainnet app. Do not enable the Pi SDK sandbox here.
      await Promise.resolve(window.Pi.init({ version: "2.0", sandbox: false }));
      piSdkReady = true;
      if (help) help.textContent = "Pi SDK is ready. Tap Connect Pi to authenticate your Mainnet account.";
      status("Pi sign-in is ready. Connect your Pi identity to continue.");
      return true;
    })();

    try {
      return await piSdkInitPromise;
    } catch (error) {
      piSdkReady = false;
      const message = errorMessage(error, "Pi SDK initialization failed.");
      if (help) help.textContent = message;
      status(message, true);
      throw error;
    } finally {
      piSdkInitializing = false;
      piSdkInitPromise = null;
      updateConnectionControls();
    }
  }

  function onIncompletePaymentFound(payment) {
    // This form never creates payments; do not attempt payment operations here.
    const paymentId = String(payment?.identifier || "unavailable");
    console.warn("[ALBUKHR CONTRIBUTOR APPLICATION] Pi reported an incomplete payment.", paymentId);
  }

  async function connectPi(forceReconnect) {
    if (piAccessToken && !forceReconnect) return true;
    if (authenticationInFlight) return false;

    if (!piSdkReady) {
      status("Pi sign-in is not ready yet. Retry the Pi SDK setup first.", true);
      return false;
    }

    authenticationInFlight = true;
    updateConnectionControls();
    status("Opening Pi authentication…");

    try {
      // Invoke authenticate before the first await so this call remains directly
      // associated with the user's Connect Pi button interaction.
      const authenticationPromise = window.Pi.authenticate(
        ["username"],
        onIncompletePaymentFound
      );
      const auth = await authenticationPromise;
      const token = String(auth?.accessToken || "").trim();
      if (!token) {
        throw new Error("Pi did not return an access token. Please approve the sign-in request and try again.");
      }

      status("Verifying your Pi identity with ALBUKHR Mainnet…");
      let identityResponse;
      try {
        identityResponse = await fetch(`${API_BASE}/api/identity/login`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json"
          },
          credentials: "omit",
          cache: "no-store",
          redirect: "error"
        });
      } catch (networkError) {
        throw new Error("Pi sign-in succeeded, but ALBUKHR could not reach its identity service. Check your connection and retry.");
      }

      const identity = await identityResponse.json().catch(() => null);
      if (
        !identityResponse.ok ||
        identity?.success !== true ||
        String(identity?.network || "").toLowerCase() !== "mainnet" ||
        !identity?.pi_uid
      ) {
        throw new Error(identity?.error || "ALBUKHR could not verify this Pi identity on Mainnet. Contact support if the problem continues.");
      }

      const username = String(identity?.username || auth?.user?.username || "").trim();
      // Keep the bearer token in memory only. Never put it in a URL or browser storage.
      piAccessToken = token;
      piUsername = username || null;
      setIdentity(true, piUsername);
      status("Pi Mainnet identity connected successfully.");
      return true;
    } catch (error) {
      console.error("[ALBUKHR CONTRIBUTOR PI AUTH]", {
        message: errorMessage(error, "Pi authentication failed.")
      });
      const message = errorMessage(error, "Pi authentication failed. Please try again inside Pi Browser.");
      const help = $("identityHelp");
      if (help) help.textContent = message;
      status(message, true);
      if (!piAccessToken) setIdentity(false, null);
      return false;
    } finally {
      authenticationInFlight = false;
      updateConnectionControls();
    }
  }

  async function api(path, options) {
    if (!piAccessToken) throw new Error("Connect your Mainnet Pi identity before continuing.");

    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${piAccessToken}`,
        ...(options?.body ? { "Content-Type": "application/json" } : {}),
        ...(options?.headers || {})
      },
      credentials: "omit",
      cache: "no-store",
      redirect: "error"
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true || String(data?.network || "").toLowerCase() !== "mainnet") {
      throw new Error(data?.error || `ALBUKHR API request failed (${response.status}).`);
    }
    return data;
  }

  function selectedAreas() {
    return Array.from(document.querySelectorAll('input[name="areas"]:checked')).map((el) => el.value);
  }

  function validateForm() {
    const fullName = $("fullName").value.trim();
    const email = $("contactEmail").value.trim().toLowerCase();
    const country = $("country").value.trim();
    const occupation = $("occupation").value.trim();
    const primaryExpertise = $("primaryExpertise").value.trim();
    const experience = $("experienceSummary").value.trim();
    const statement = $("contributionStatement").value.trim();
    const areas = selectedAreas();

    if (fullName.length < 2 || fullName.length > 120) throw new Error("Enter a valid full name (2–120 characters).");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("Enter a valid contact email address.");
    if (!country || country.length > 100) throw new Error("Enter your country.");
    if (!occupation || occupation.length > 120) throw new Error("Enter your current occupation or role.");
    if (!primaryExpertise || primaryExpertise.length > 120) throw new Error("Enter your primary expertise.");
    if (areas.length < 1 || areas.length > 5) throw new Error("Choose between 1 and 5 contribution areas.");
    if (experience.length < MIN_TEXT || experience.length > 2000) throw new Error("Relevant experience must be 50–2,000 characters.");
    if (statement.length < MIN_TEXT || statement.length > 2000) throw new Error("Your contribution statement must be 50–2,000 characters.");
    if (!$("privacyConsent").checked) throw new Error("Read and accept the application privacy notice before submitting.");

    return {
      full_name: fullName,
      contact_email: email,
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
    if (!app) {
      $("applicationResult").classList.add("hidden");
      status("No Contributor application was found for this authenticated Pi identity.");
      return;
    }

    const statusValue = String(app.status || "submitted").toLowerCase();
    $("resultTitle").textContent = statusValue === "onboarded" ? "Contributor onboarding completed" : "Application status";
    $("resultMessage").textContent = app.applicant_status_message || "Your application status is recorded by ALBUKHR. The review team will update it when there is a decision or request for information.";
    $("resultReference").textContent = app.application_ref || "Not available";
    $("resultState").textContent = statusValue.replaceAll("_", " ").toUpperCase();
    $("applicationResult").classList.remove("hidden");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitInFlight) return;

    const button = $("submitApplicationButton");
    try {
      submitInFlight = true;
      button.disabled = true;
      status("Validating your application…");
      const payload = validateForm();
      const connected = await connectPi(false);
      if (!connected) throw new Error("Pi Mainnet authentication is required before submitting the application.");
      status("Submitting securely to the ALBUKHR Mainnet API…");
      const result = await api("/api/contributor/applications", { method: "POST", body: JSON.stringify(payload) });
      const app = result.data?.application || result.application || null;
      if (!app?.application_ref) throw new Error("The server did not confirm an application reference. Please check status before retrying.");
      renderApplication(app);
      status("Application submitted successfully.");
      $("checkStatusButton").disabled = false;
    } catch (error) {
      console.error("[ALBUKHR CONTRIBUTOR APPLICATION]", error);
      status(error?.message || "Application could not be submitted.", true);
    } finally {
      submitInFlight = false;
      button.disabled = false;
    }
  }

  async function checkStatus() {
    try {
      const connected = await connectPi(false);
      if (!connected) throw new Error("Connect your Pi Mainnet identity before checking application status.");
      status("Checking application status…");
      const result = await api("/api/contributor/application/status", { method: "GET" });
      renderApplication(result.data?.application || null);
    } catch (error) {
      console.error("[ALBUKHR CONTRIBUTOR APPLICATION STATUS]", error);
      status(error?.message || "Application status could not be loaded.", true);
    }
  }

  async function handleConnectButtonClick() {
    if (piSdkInitializing || authenticationInFlight) return;

    if (!piSdkReady) {
      status("Retrying Pi SDK setup…");
      try {
        await initializePiSdk(true);
        status("Pi SDK is ready. Tap Connect Pi again to open the sign-in request.");
      } catch (error) {
        const message = errorMessage(error, "Pi SDK setup failed.");
        status(message, true);
      }
      return;
    }

    await connectPi(true);
  }

  const connectButton = $("connectPiButton");
  if (connectButton) connectButton.addEventListener("click", handleConnectButtonClick);
  $("applicationForm").addEventListener("submit", handleSubmit);
  $("checkStatusButton").addEventListener("click", checkStatus);

  document.querySelectorAll('input[name="areas"]').forEach((el) => el.addEventListener("change", () => {
    const selected = selectedAreas();
    if (selected.length > 5) {
      el.checked = false;
      status("Choose no more than five contribution areas.", true);
    } else if (selected.length) {
      status("");
    }
  }));

  setIdentity(false, null);
  updateConnectionControls();

  // Initialize as soon as the deferred Pi SDK script has loaded. The Connect Pi
  // click will therefore call authenticate without waiting for init first.
  initializePiSdk(false).catch(() => {
    // The detailed error is displayed in the identity panel and form status.
  });
})(window, document);

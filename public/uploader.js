const uploadForm = document.getElementById("uploadForm");
const uploadMsg = document.getElementById("uploadMsg");

const userId = getOrCreateUserId();
let authUser = getAuthUser();
let authToken = localStorage.getItem("campus_auth_token") || "";

function getOrCreateUserId() {
  const key = "photocopy_user_id";
  let id = localStorage.getItem(key);
  if (!id) {
    id = `u-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

function getAuthUser() {
  try {
    const raw = localStorage.getItem("campus_auth_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function api(url, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const response = await fetch(url, {
    headers,
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

async function requireLogin() {
  if (!authToken) {
    window.location.href = "/signin.html";
    return false;
  }
  try {
    const data = await api("/api/auth/me");
    authUser = data.user;
    return true;
  } catch {
    localStorage.removeItem("campus_auth_token");
    localStorage.removeItem("campus_auth_user");
    window.location.href = "/signin.html";
    return false;
  }
}

function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  uploadMsg.textContent = "Uploading...";
  try {
    const form = new FormData(uploadForm);
    const payload = {
      title: form.get("title"),
      college: form.get("college"),
      branch: form.get("branch"),
      semester: form.get("semester"),
      subject: form.get("subject"),
      resourceType: form.get("resourceType"),
      examYear: form.get("examYear"),
      description: form.get("description"),
      uploaderName: authUser?.name || form.get("uploaderName") || "Anonymous",
      uploaderId: authUser?.id || userId
    };

    const file = form.get("file");
    if (file && file.size > 0) {
      payload.fileName = file.name;
      payload.fileData = await toDataUrl(file);
    }

    await api("/api/resources", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    uploadForm.reset();
    uploadMsg.textContent = "Upload successful. Resource is now live in Access Portal.";
  } catch (error) {
    uploadMsg.textContent = `Error: ${error.message}`;
  }
});

requireLogin();

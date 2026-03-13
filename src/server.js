const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");
const { MongoClient } = require("mongodb");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const UPLOADS_DIR = path.join(ROOT, "uploads");
const RESOURCES_FILE = path.join(DATA_DIR, "resources.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || "";
const MONGODB_DB = process.env.MONGODB_DB || "photocopy_economy";
const MONGODB_COLLECTION = process.env.MONGODB_COLLECTION || "resources";
const AUTO_DELETE_RATING_THRESHOLD = 2.5;
const AUTO_DELETE_REPORT_THRESHOLD = 30;
const REPORT_RATING_PENALTY = 0.1;
const ADMIN_EMAIL = "durgaprasadkalavalapalli756@gmail.com";
const ADMIN_NAME = "Durgaprasad";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Durgaprasad@123";

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

const dataStore = {
  mode: "file",
  client: null,
  collection: null,
  userCollection: null
};

const sessionStore = new Map();

async function ensureSetup() {
  await fsp.mkdir(PUBLIC_DIR, { recursive: true });
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.mkdir(UPLOADS_DIR, { recursive: true });

  try {
    await fsp.access(RESOURCES_FILE);
  } catch {
    await fsp.writeFile(RESOURCES_FILE, JSON.stringify([], null, 2), "utf8");
  }

  try {
    await fsp.access(USERS_FILE);
  } catch {
    await fsp.writeFile(USERS_FILE, JSON.stringify([], null, 2), "utf8");
  }

  if (MONGODB_URI) {
    try {
      console.log(`Connecting to MongoDB: ${MONGODB_URI}`);
      const client = new MongoClient(MONGODB_URI);
      await client.connect();
      console.log("MongoDB Connected Successfully");

      dataStore.mode = "mongo";
      dataStore.client = client;
      dataStore.collection = client.db(MONGODB_DB).collection(MONGODB_COLLECTION);
      dataStore.userCollection = client.db(MONGODB_DB).collection("users");

      const count = await dataStore.collection.countDocuments();
      if (count === 0) {
        const seedRaw = await fsp.readFile(RESOURCES_FILE, "utf8");
        const seed = JSON.parse(seedRaw);
        if (seed.length > 0) {
          await dataStore.collection.insertMany(seed);
          console.log(`Seeded MongoDB with ${seed.length} resources`);
        }
      }
    } catch (err) {
      console.error("MongoDB Connection Error:", err);
      console.log("Falling back to file datastore.");
      dataStore.mode = "file";
      dataStore.client = null;
      dataStore.collection = null;
    }
  } else {
    console.log("MONGODB_URI is not set. Using file datastore.");
  }

  await ensureAdminUser();
}

async function readResources() {
  if (dataStore.mode === "mongo") {
    return dataStore.collection.find({}, { projection: { _id: 0 } }).toArray();
  }
  const raw = await fsp.readFile(RESOURCES_FILE, "utf8");
  return JSON.parse(raw);
}

async function writeResources(resources) {
  if (dataStore.mode === "mongo") {
    await dataStore.collection.deleteMany({});
    if (resources.length > 0) {
      await dataStore.collection.insertMany(resources);
    }
    return;
  }
  await fsp.writeFile(RESOURCES_FILE, JSON.stringify(resources, null, 2), "utf8");
}

async function readUsers() {
  if (dataStore.mode === "mongo") {
    return dataStore.userCollection.find({}, { projection: { _id: 0 } }).toArray();
  }
  const raw = await fsp.readFile(USERS_FILE, "utf8");
  return JSON.parse(raw);
}

async function writeUsers(users) {
  if (dataStore.mode === "mongo") {
    await dataStore.userCollection.deleteMany({});
    if (users.length > 0) {
      await dataStore.userCollection.insertMany(users);
    }
    return;
  }
  await fsp.writeFile(USERS_FILE, JSON.stringify(users, null, 2), "utf8");
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

function createSession(user) {
  const token = crypto.randomUUID();
  sessionStore.set(token, {
    id: user.id,
    name: user.name,
    email: user.email,
    isAdmin: Boolean(user.isAdmin)
  });
  return token;
}

function getSessionUser(req) {
  const auth = req.headers.authorization || "";
  const xToken = req.headers["x-auth-token"] || "";
  let token = "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    token = auth.slice(7).trim();
  } else if (xToken) {
    token = String(xToken).trim();
  }
  if (!token) return null;
  return sessionStore.get(token) || null;
}

function requireAuth(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendJson(res, 401, { error: "Sign in required." });
    return null;
  }
  return sessionUser;
}

async function ensureAdminUser() {
  const users = await readUsers();
  const existing = users.find((u) => String(u.email).toLowerCase() === ADMIN_EMAIL.toLowerCase());
  if (!existing) {
    users.push({
      id: crypto.randomUUID(),
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      passwordHash: hashPassword(ADMIN_PASSWORD),
      isAdmin: true,
      createdAt: new Date().toISOString()
    });
    await writeUsers(users);
  } else if (!existing.isAdmin) {
    existing.isAdmin = true;
    await writeUsers(users);
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(text)
  });
  res.end(text);
}

async function parseJsonBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 15 * 1024 * 1024) {
      throw new Error("Payload too large");
    }
  }

  if (!body) {
    return {};
  }
  return JSON.parse(body);
}

function sanitizeFileName(name) {
  return String(name || "upload.bin")
    .trim()
    .replace(/[^\w.\-]/g, "_")
    .slice(0, 100);
}

function sanitizePathSegment(value, fallback) {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^\w\- ]/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 60);
  return cleaned || fallback;
}

function inferTags(title, subject, type, fileName) {
  const hay = `${title} ${subject} ${type} ${fileName}`.toLowerCase();
  const tags = new Set();
  if (hay.includes("question") || hay.includes("qp")) tags.add("question-paper");
  if (hay.includes("lab")) tags.add("lab");
  if (hay.includes("assignment")) tags.add("assignment");
  if (hay.includes("notes")) tags.add("notes");
  if (hay.includes("internal")) tags.add("internal-exam");
  if (hay.includes("end sem") || hay.includes("semester exam")) tags.add("semester-exam");
  return Array.from(tags);
}

function computeContributorMap(resources) {
  const map = new Map();
  for (const r of resources) {
    const nameKey = String(r.uploaderName || "Unknown").trim().toLowerCase();
    const key = nameKey || r.uploaderId || "unknown";
    if (!map.has(key)) {
      map.set(key, {
        uploaderId: r.uploaderId || "unknown",
        uploaderName: r.uploaderName || "Unknown",
        uploads: 0,
        upvotes: 0,
        downvotes: 0,
        downloads: 0,
        ratingSum: 0,
        ratingCount: 0,
        flags: 0
      });
    }
    const entry = map.get(key);
    entry.uploads += 1;
    entry.upvotes += r.upvotes || 0;
    entry.downvotes += r.downvotes || 0;
    entry.downloads += r.downloads || 0;
    entry.ratingSum += r.ratingSum || 0;
    entry.ratingCount += r.ratingCount || 0;
    entry.flags += (r.flags || []).length;
  }

  const scored = Array.from(map.values()).map((item) => {
    const avgRating = item.ratingCount ? item.ratingSum / item.ratingCount : 0;
    const score =
      item.uploads * 10 +
      item.upvotes * 2 -
      item.downvotes * 1.5 +
      item.downloads * 0.15 +
      avgRating * 6 -
      item.flags * 3;
    return {
      ...item,
      avgRating: Number(avgRating.toFixed(2)),
      score: Number(score.toFixed(2))
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function matchesResource(resource, query) {
  const fields = ["college", "branch", "semester", "resourceType"];
  for (const field of fields) {
    if (query[field] && String(resource[field]).toLowerCase() !== String(query[field]).toLowerCase()) {
      return false;
    }
  }

  if (query.subject) {
    const subjectNeedle = String(query.subject).toLowerCase();
    const subjectHay = String(resource.subject || "").toLowerCase();
    if (!subjectHay.includes(subjectNeedle)) {
      return false;
    }
  }

  if (query.yearUploaded && String(resource.yearUploaded) !== String(query.yearUploaded)) {
    return false;
  }

  if (query.q) {
    const hay = [
      resource.title,
      resource.subject,
      resource.description,
      resource.resourceType,
      resource.uploaderName,
      ...(resource.tags || [])
    ]
      .join(" ")
      .toLowerCase();
    if (!hay.includes(String(query.q).toLowerCase())) {
      return false;
    }
  }

  return true;
}

function withDerivedFields(resource) {
  const baseRating = resource.ratingCount ? resource.ratingSum / resource.ratingCount : 0;
  const reportPenalty = Number(resource.reportPenalty || 0);
  const rating = Math.max(0, baseRating - reportPenalty);
  const helpfulness = (resource.upvotes || 0) - (resource.downvotes || 0);
  const verified = helpfulness >= 3 || (resource.flags || []).length === 0 && (resource.downloads || 0) >= 15;
  return {
    ...resource,
    baseRating: Number(baseRating.toFixed(2)),
    reportPenalty: Number(reportPenalty.toFixed(2)),
    rating: Number(rating.toFixed(2)),
    helpfulness,
    verified
  };
}

function shouldAutoDelete(resource) {
  const reportCount = (resource.flags || []).length;
  const baseRating = resource.ratingCount ? resource.ratingSum / resource.ratingCount : 0;
  const reportPenalty = Number(resource.reportPenalty || 0);
  const adjustedRating = Math.max(0, baseRating - reportPenalty);
  return reportCount >= AUTO_DELETE_REPORT_THRESHOLD && adjustedRating < AUTO_DELETE_RATING_THRESHOLD;
}

async function cleanupResourceFile(resource) {
  if (!resource.filePath) return;
  const absolute = path.join(ROOT, resource.filePath.replace(/^\//, ""));
  try {
    await fsp.unlink(absolute);
  } catch {
    // Ignore missing files during cleanup.
  }
}

function applySort(resources, sortBy) {
  if (sortBy === "relevance") {
    resources.sort((a, b) => b.relevanceScore - a.relevanceScore || new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  } else if (sortBy === "downloads") {
    resources.sort((a, b) => b.downloads - a.downloads);
  } else if (sortBy === "rating") {
    resources.sort((a, b) => b.rating - a.rating);
  } else {
    resources.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  }
  return resources;
}

function addRelevanceScore(resource, query) {
  let score = 0;
  const q = String(query.q || "").toLowerCase();
  const subjectQuery = String(query.subject || "").toLowerCase();
  const title = String(resource.title || "").toLowerCase();
  const subject = String(resource.subject || "").toLowerCase();
  const description = String(resource.description || "").toLowerCase();
  const type = String(resource.resourceType || "").toLowerCase();

  if (subjectQuery) {
    if (subject === subjectQuery) score += 100;
    else if (subject.startsWith(subjectQuery)) score += 60;
    else if (subject.includes(subjectQuery)) score += 40;
  }

  if (q) {
    if (title.includes(q)) score += 35;
    if (subject.includes(q)) score += 45;
    if (description.includes(q)) score += 15;
    if (type.includes(q)) score += 10;
  }

  score += Math.min(resource.downloads || 0, 20) * 0.2;
  score += Math.max(0, resource.rating || 0);

  return { ...resource, relevanceScore: Number(score.toFixed(2)) };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || "GET";

  if (method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      service: "photocopy-economy",
      datastore: dataStore.mode
    });
  }

  if (method === "POST" && pathname === "/api/auth/signup") {
    const payload = await parseJsonBody(req);
    const name = String(payload.name || "").trim();
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    if (!name || !email || password.length < 6) {
      return sendJson(res, 400, { error: "Name, email and password (min 6 chars) are required." });
    }
    if (email === ADMIN_EMAIL.toLowerCase()) {
      return sendJson(res, 403, { error: "This email is reserved for admin login only." });
    }

    const users = await readUsers();
    const exists = users.find((u) => String(u.email).toLowerCase() === email);
    if (exists) return sendJson(res, 409, { error: "Email already registered." });

    const user = {
      id: crypto.randomUUID(),
      name,
      email,
      passwordHash: hashPassword(password),
      isAdmin: false,
      createdAt: new Date().toISOString()
    };
    users.push(user);
    await writeUsers(users);
    const token = createSession(user);
    return sendJson(res, 201, {
      token,
      user: { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin }
    });
  }

  if (method === "POST" && pathname === "/api/auth/signin") {
    const payload = await parseJsonBody(req);
    const email = String(payload.email || "").trim().toLowerCase();
    const password = String(payload.password || "");
    const users = await readUsers();
    const user = users.find((u) => String(u.email).toLowerCase() === email);
    if (!user || user.passwordHash !== hashPassword(password)) {
      return sendJson(res, 401, { error: "Invalid email or password." });
    }
    const token = createSession(user);
    return sendJson(res, 200, {
      token,
      user: { id: user.id, name: user.name, email: user.email, isAdmin: Boolean(user.isAdmin) }
    });
  }

  if (method === "GET" && pathname === "/api/auth/me") {
    const sessionUser = getSessionUser(req);
    if (!sessionUser) return sendJson(res, 401, { error: "Not signed in." });
    return sendJson(res, 200, { user: sessionUser });
  }

  if (method === "GET" && pathname === "/api/meta") {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resources = await readResources();
    const fields = {
      college: new Set(),
      branch: new Set(),
      semester: new Set(),
      subject: new Set(),
      resourceType: new Set(),
      yearUploaded: new Set()
    };
    for (const r of resources) {
      Object.keys(fields).forEach((key) => fields[key].add(String(r[key] || "").trim()));
    }
    const output = {};
    Object.keys(fields).forEach((key) => {
      output[key] = Array.from(fields[key]).filter(Boolean).sort();
    });
    return sendJson(res, 200, output);
  }

  if (method === "GET" && pathname === "/api/resources") {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const resources = await readResources();
    const filtered = resources
      .filter((r) => matchesResource(r, query))
      .map(withDerivedFields);
    const withScore = filtered.map((item) => addRelevanceScore(item, query));
    const sortBy = urlObj.searchParams.get("sortBy") || (query.q || query.subject ? "relevance" : "recent");
    const sorted = applySort(withScore, sortBy);
    return sendJson(res, 200, { items: sorted, total: sorted.length });
  }

  if (method === "GET" && pathname === "/api/contributors") {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resources = await readResources();
    const college = String(urlObj.searchParams.get("college") || "").trim().toLowerCase();
    const scopedResources = college
      ? resources.filter((r) => String(r.college || "").trim().toLowerCase() === college)
      : resources;
    const leaderboard = computeContributorMap(scopedResources);
    return sendJson(res, 200, { items: leaderboard });
  }

  if (method === "POST" && pathname === "/api/resources") {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const payload = await parseJsonBody(req);

    const required = ["title", "college", "branch", "semester", "subject", "resourceType"];
    for (const field of required) {
      if (!payload[field] || !String(payload[field]).trim()) {
        return sendJson(res, 400, { error: `Missing required field: ${field}` });
      }
    }

    if (!payload.fileData || !payload.fileName) {
      return sendJson(res, 400, { error: "PDF file is required." });
    }

    let filePath = "";
    let fileName = "";
    let mimeType = "";

    if (payload.fileData && payload.fileName) {
      const cleanName = sanitizeFileName(payload.fileName);
      const resourceId = crypto.randomUUID();
      const ext = path.extname(cleanName).toLowerCase() || ".bin";

      const parts = String(payload.fileData).split(",");
      if (parts.length !== 2) {
        return sendJson(res, 400, { error: "Invalid fileData. Expected data URL format." });
      }
      const header = parts[0];
      const b64 = parts[1];
      const maybeMime = header.match(/^data:(.*);base64$/);
      mimeType = maybeMime ? maybeMime[1] : "application/octet-stream";

      const isPdfMime = mimeType === "application/pdf";
      const isPdfExt = ext === ".pdf";
      if (!isPdfMime && !isPdfExt) {
        return sendJson(res, 400, { error: "Only PDF files are allowed." });
      }

      const collegeDir = sanitizePathSegment(payload.college, "unknown_college");
      const subjectDir = sanitizePathSegment(payload.subject, "unknown_subject");
      const targetDir = path.join(UPLOADS_DIR, collegeDir, subjectDir);
      await fsp.mkdir(targetDir, { recursive: true });

      const fileBase = `${resourceId}.pdf`;
      const absolute = path.join(targetDir, fileBase);
      await fsp.writeFile(absolute, Buffer.from(b64, "base64"));
      filePath = `/uploads/${collegeDir}/${subjectDir}/${fileBase}`;
      fileName = cleanName.endsWith(".pdf") ? cleanName : `${cleanName}.pdf`;
      mimeType = "application/pdf";
    }

    const resources = await readResources();
    const now = new Date().toISOString();
    const newResource = {
      id: crypto.randomUUID(),
      title: String(payload.title).trim(),
      description: String(payload.description || "").trim(),
      college: String(payload.college).trim(),
      branch: String(payload.branch).trim(),
      semester: String(payload.semester).trim(),
      subject: String(payload.subject).trim(),
      resourceType: String(payload.resourceType).trim(),
      examYear: String(payload.examYear || "").trim(),
      yearUploaded: String(new Date().getFullYear()),
      tags: inferTags(payload.title, payload.subject, payload.resourceType, fileName),
      uploaderId: String(payload.uploaderId || "anonymous"),
      uploaderName: String(payload.uploaderName || "Anonymous"),
      uploadedAt: now,
      filePath,
      fileName,
      mimeType,
      downloads: 0,
      upvotes: 0,
      downvotes: 0,
      ratingSum: 0,
      ratingCount: 0,
      flags: [],
      reportPenalty: 0,
      voteMap: {},
      ratingMap: {}
    };

    resources.push(newResource);
    await writeResources(resources);
    return sendJson(res, 201, withDerivedFields(newResource));
  }

  const voteMatch = pathname.match(/^\/api\/resources\/([^/]+)\/vote$/);
  if (method === "POST" && voteMatch) {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resourceId = voteMatch[1];
    const payload = await parseJsonBody(req);
    const userId = String(payload.userId || "anonymous");
    const value = Number(payload.value);
    if (![1, -1].includes(value)) {
      return sendJson(res, 400, { error: "value must be 1 or -1" });
    }
    const resources = await readResources();
    const idx = resources.findIndex((r) => r.id === resourceId);
    if (idx < 0) return sendJson(res, 404, { error: "Resource not found" });

    const r = resources[idx];
    const previous = Number(r.voteMap?.[userId] || 0);
    r.voteMap = r.voteMap || {};

    if (previous === 1) r.upvotes -= 1;
    if (previous === -1) r.downvotes -= 1;

    r.voteMap[userId] = value;
    if (value === 1) r.upvotes += 1;
    if (value === -1) r.downvotes += 1;

    resources[idx] = r;
    await writeResources(resources);
    return sendJson(res, 200, withDerivedFields(r));
  }

  const rateMatch = pathname.match(/^\/api\/resources\/([^/]+)\/rate$/);
  if (method === "POST" && rateMatch) {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resourceId = rateMatch[1];
    const payload = await parseJsonBody(req);
    const userId = String(payload.userId || "anonymous");
    const rating = Number(payload.rating);
    if (!(rating >= 1 && rating <= 5)) {
      return sendJson(res, 400, { error: "rating must be between 1 and 5" });
    }
    const resources = await readResources();
    const idx = resources.findIndex((r) => r.id === resourceId);
    if (idx < 0) return sendJson(res, 404, { error: "Resource not found" });

    const r = resources[idx];
    r.ratingMap = r.ratingMap || {};
    const previous = Number(r.ratingMap[userId] || 0);
    if (previous > 0) {
      r.ratingSum -= previous;
      r.ratingCount -= 1;
    }
    r.ratingMap[userId] = rating;
    r.ratingSum += rating;
    r.ratingCount += 1;

    if (shouldAutoDelete(r)) {
      await cleanupResourceFile(r);
      resources.splice(idx, 1);
      await writeResources(resources);
      return sendJson(res, 200, {
        deleted: true,
        resourceId,
        reason: "Auto-deleted: rating below 2.5 with 30+ reports."
      });
    }

    resources[idx] = r;
    await writeResources(resources);
    return sendJson(res, 200, withDerivedFields(r));
  }

  const flagMatch = pathname.match(/^\/api\/resources\/([^/]+)\/flag$/);
  if (method === "POST" && flagMatch) {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resourceId = flagMatch[1];
    const payload = await parseJsonBody(req);
    const userId = String(payload.userId || "anonymous");
    const reason = String(payload.reason || "No reason provided").slice(0, 200);
    const resources = await readResources();
    const idx = resources.findIndex((r) => r.id === resourceId);
    if (idx < 0) return sendJson(res, 404, { error: "Resource not found" });

    const r = resources[idx];
    r.flags = r.flags || [];
    const already = r.flags.find((item) => item.userId === userId);
    if (!already) {
      r.flags.push({ userId, reason, at: new Date().toISOString() });
      r.reportPenalty = Number((Number(r.reportPenalty || 0) + REPORT_RATING_PENALTY).toFixed(2));
    }

    if (shouldAutoDelete(r)) {
      await cleanupResourceFile(r);
      resources.splice(idx, 1);
      await writeResources(resources);
      return sendJson(res, 200, {
        deleted: true,
        resourceId,
        reason: "Auto-deleted: rating below 2.5 with 30+ reports."
      });
    }
    resources[idx] = r;
    await writeResources(resources);
    return sendJson(res, 200, withDerivedFields(r));
  }

  const downloadMatch = pathname.match(/^\/api\/resources\/([^/]+)\/download$/);
  if (method === "GET" && downloadMatch) {
    const sessionUser = requireAuth(req, res);
    if (!sessionUser) return true;
    const resourceId = downloadMatch[1];
    const resources = await readResources();
    const idx = resources.findIndex((r) => r.id === resourceId);
    if (idx < 0) return sendJson(res, 404, { error: "Resource not found" });

    const resource = resources[idx];
    if (!resource.filePath) {
      return sendJson(res, 400, { error: "No file attached to this resource" });
    }
    const absolute = path.join(ROOT, resource.filePath.replace(/^\//, ""));
    if (!fs.existsSync(absolute)) {
      return sendJson(res, 404, { error: "File not found on server" });
    }

    resource.downloads += 1;
    resources[idx] = resource;
    await writeResources(resources);

    const stat = await fsp.stat(absolute);
    res.writeHead(200, {
      "Content-Type": resource.mimeType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${resource.fileName || "resource.bin"}"`,
      "Content-Length": stat.size
    });
    fs.createReadStream(absolute).pipe(res);
    return;
  }

  const deleteMatch = pathname.match(/^\/api\/resources\/([^/]+)$/);
  if (method === "DELETE" && deleteMatch) {
    const sessionUser = getSessionUser(req);
    if (!sessionUser || !sessionUser.isAdmin) {
      return sendJson(res, 403, { error: "Admin access required." });
    }
    const resourceId = deleteMatch[1];
    const resources = await readResources();
    const idx = resources.findIndex((r) => r.id === resourceId);
    if (idx < 0) return sendJson(res, 404, { error: "Resource not found" });
    const resource = resources[idx];
    await cleanupResourceFile(resource);
    resources.splice(idx, 1);
    await writeResources(resources);
    return sendJson(res, 200, { deleted: true, resourceId });
  }

  return false;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf"
};

async function serveStatic(res, targetPath) {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(ROOT)) {
    return sendText(res, 403, "Forbidden");
  }

  try {
    const stat = await fsp.stat(resolved);
    if (!stat.isFile()) return sendText(res, 404, "Not found");
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(resolved).pipe(res);
  } catch {
    sendText(res, 404, "Not found");
  }
}

async function main() {
  await ensureSetup();

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || "/", `http://${req.headers.host}`);

      if (urlObj.pathname.startsWith("/api/")) {
        const handled = await handleApi(req, res, urlObj);
        if (handled !== false) return;
      }

      if (urlObj.pathname.startsWith("/uploads/")) {
        return serveStatic(res, path.join(ROOT, urlObj.pathname.replace(/^\//, "")));
      }

      const staticPath = urlObj.pathname === "/" ? "/index.html" : urlObj.pathname;
      return serveStatic(res, path.join(PUBLIC_DIR, staticPath));
    } catch (error) {
      console.error(error);
      sendJson(res, 500, { error: "Internal server error", details: error.message });
    }
  });

  server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Datastore: ${dataStore.mode}`);
    if (dataStore.mode === "mongo") {
      console.log(`MongoDB: db=${MONGODB_DB}, collection=${MONGODB_COLLECTION}`);
    }
  });
}

main().catch((error) => {
  console.error("Failed to boot server:", error);
  process.exit(1);
});

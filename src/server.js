require("dotenv/config");

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const { db, seedAdmin, seedGroups, publicUser } = require("./db");
const { calculatePoints, calculateGroupTeamPoints } = require("./scoring");

const app = express();
const port = Number(process.env.PORT || 3000);

seedAdmin();
seedGroups();

app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const index = part.indexOf("=");
    if (index === -1) return null;
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(Boolean));
}

function cookieOptions(maxAgeSeconds) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure}`;
}

function createSession(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 30;
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(token, user.id, expiresAt);
  res.setHeader("Set-Cookie", `gc_session=${encodeURIComponent(token)}; ${cookieOptions(60 * 60 * 24 * 30)}`);
}

function clearSession(req, res) {
  if (req.sessionToken) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(req.sessionToken);
  }
  res.setHeader("Set-Cookie", `gc_session=; ${cookieOptions(0)}`);
}

app.use((req, res, next) => {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.gc_session;
  if (!token) return next();

  const row = db.prepare(`
    SELECT s.token, s.expires_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);

  if (!row || row.expires_at < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return next();
  }

  req.sessionToken = token;
  req.user = row;
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "يجب تسجيل الدخول أولا." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "هذه الصفحة للمدير فقط." });
  }
  next();
}

function requireNonNegativeInteger(value, fieldName) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    const error = new Error(`قيمة ${fieldName} غير صحيحة.`);
    error.statusCode = 400;
    throw error;
  }
  return number;
}

function mapMatch(row) {
  return {
    id: row.id,
    teamA: row.team_a,
    teamB: row.team_b,
    kickoffAt: row.kickoff_at,
    status: row.status,
    scoreA: row.score_a,
    scoreB: row.score_b,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapPrediction(row) {
  return {
    id: row.id,
    userId: row.user_id,
    matchId: row.match_id,
    scoreA: row.score_a,
    scoreB: row.score_b,
    createdAt: row.created_at
  };
}

function groupsWithTeams() {
  const groups = db.prepare("SELECT * FROM groups ORDER BY code").all();
  const teams = db.prepare("SELECT * FROM group_teams ORDER BY group_id, initial_position").all();
  return groups.map((group) => ({
    id: group.id,
    code: group.code,
    name: group.name,
    status: group.status,
    createdAt: group.created_at,
    updatedAt: group.updated_at,
    teams: teams.filter((team) => team.group_id === group.id).map((team) => ({
      id: team.id,
      groupId: team.group_id,
      name: team.team_name,
      initialPosition: team.initial_position,
      finalPosition: team.final_position
    }))
  }));
}

function groupPredictionRows(userId) {
  return db.prepare(`
    SELECT gp.*, gt.team_name, gt.final_position, g.code, g.status
    FROM group_predictions gp
    JOIN group_teams gt ON gt.id = gp.team_id
    JOIN groups g ON g.id = gp.group_id
    WHERE gp.user_id = ?
    ORDER BY g.code, gp.predicted_position
  `).all(userId).map((row) => ({
    id: row.id,
    userId: row.user_id,
    groupId: row.group_id,
    groupCode: row.code,
    teamId: row.team_id,
    teamName: row.team_name,
    predictedPosition: row.predicted_position,
    finalPosition: row.final_position,
    points: row.status === "finished" && row.final_position ? calculateGroupTeamPoints(row.final_position, row.predicted_position) : null,
    createdAt: row.created_at
  }));
}

function rankingRows() {
  const users = db.prepare("SELECT id, name, username, role, created_at FROM users WHERE role = 'user'").all();
  const matches = db.prepare("SELECT * FROM matches WHERE status = 'finished' AND score_a IS NOT NULL AND score_b IS NOT NULL").all();
  const predictions = db.prepare("SELECT * FROM predictions").all();
  const matchesById = new Map(matches.map((match) => [match.id, match]));
  const groupPredictions = db.prepare(`
    SELECT gp.*, gt.final_position, g.status
    FROM group_predictions gp
    JOIN group_teams gt ON gt.id = gp.team_id
    JOIN groups g ON g.id = gp.group_id
  `).all();

  return users.map((user) => {
    const userPredictions = predictions.filter((prediction) => prediction.user_id === user.id);
    const matchTotal = userPredictions.reduce((sum, prediction) => {
      const match = matchesById.get(prediction.match_id);
      if (!match) return sum;
      return sum + calculatePoints(match.score_a, match.score_b, prediction.score_a, prediction.score_b);
    }, 0);
    const userGroupPredictions = groupPredictions.filter((prediction) => prediction.user_id === user.id);
    const groupTotal = userGroupPredictions.reduce((sum, prediction) => {
      if (prediction.status !== "finished" || !prediction.final_position) return sum;
      return sum + calculateGroupTeamPoints(prediction.final_position, prediction.predicted_position);
    }, 0);

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      total: matchTotal + groupTotal,
      matchTotal,
      groupTotal,
      predictionsCount: userPredictions.length,
      groupPredictionsCount: new Set(userGroupPredictions.map((prediction) => prediction.group_id)).size,
      createdAt: user.created_at
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "ar"));
}

app.get("/api/me", (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (name.length < 2) return res.status(400).json({ error: "اكتب الاسم الظاهر بشكل صحيح." });
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) return res.status(400).json({ error: "اسم المستخدم يجب أن يكون 3 أحرف على الأقل وبالإنجليزية أو الأرقام." });
    if (password.length < 4) return res.status(400).json({ error: "كلمة المرور يجب أن تكون 4 أحرف على الأقل." });
    if (username === String(process.env.ADMIN_USERNAME || "admin").toLowerCase()) return res.status(400).json({ error: "اسم المستخدم محجوز للمدير." });

    const passwordHash = await bcrypt.hash(password, 12);
    const info = db.prepare(`
      INSERT INTO users (name, username, password_hash, role)
      VALUES (?, ?, ?, 'user')
    `).run(name, username, passwordHash);

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
    createSession(res, user);
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "اسم المستخدم موجود مسبقا." });
    }
    next(error);
  }
});

app.post("/api/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "بيانات الدخول غير صحيحة." });
  }

  createSession(res, user);
  res.json({ user: publicUser(user) });
});

app.post("/api/auth/logout", (req, res) => {
  clearSession(req, res);
  res.json({ ok: true });
});

app.get("/api/matches", requireAuth, (req, res) => {
  const matches = db.prepare("SELECT * FROM matches ORDER BY COALESCE(kickoff_at, created_at), id").all().map(mapMatch);
  res.json({ matches });
});

app.post("/api/matches", requireAdmin, (req, res) => {
  const teamA = String(req.body.teamA || "").trim();
  const teamB = String(req.body.teamB || "").trim();
  const kickoffAt = req.body.kickoffAt ? String(req.body.kickoffAt) : null;
  const status = ["open", "closed"].includes(req.body.status) ? req.body.status : "open";

  if (!teamA || !teamB) return res.status(400).json({ error: "اكتب اسمي الفريقين." });

  const info = db.prepare(`
    INSERT INTO matches (team_a, team_b, kickoff_at, status)
    VALUES (?, ?, ?, ?)
  `).run(teamA, teamB, kickoffAt, status);

  res.status(201).json({ match: mapMatch(db.prepare("SELECT * FROM matches WHERE id = ?").get(info.lastInsertRowid)) });
});

app.patch("/api/matches/:id", requireAdmin, (req, res, next) => {
  try {
    const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(req.params.id);
    if (!match) return res.status(404).json({ error: "المباراة غير موجودة." });

    const status = ["open", "closed", "finished"].includes(req.body.status) ? req.body.status : match.status;
    const scoreA = req.body.scoreA === null || req.body.scoreA === undefined || req.body.scoreA === "" ? null : requireNonNegativeInteger(req.body.scoreA, "أهداف الفريق الأول");
    const scoreB = req.body.scoreB === null || req.body.scoreB === undefined || req.body.scoreB === "" ? null : requireNonNegativeInteger(req.body.scoreB, "أهداف الفريق الثاني");

    if (status === "finished" && (scoreA === null || scoreB === null)) {
      return res.status(400).json({ error: "يجب إدخال نتيجة الفريقين قبل اعتماد المباراة." });
    }

    db.prepare(`
      UPDATE matches
      SET status = ?, score_a = ?, score_b = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, scoreA, scoreB, match.id);

    res.json({ match: mapMatch(db.prepare("SELECT * FROM matches WHERE id = ?").get(match.id)) });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/matches/:id", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM matches WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.get("/api/predictions/me", requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, m.team_a, m.team_b, m.score_a AS actual_a, m.score_b AS actual_b, m.status
    FROM predictions p
    JOIN matches m ON m.id = p.match_id
    WHERE p.user_id = ?
  `).all(req.user.id).map((row) => ({
    id: row.id,
    userId: row.user_id,
    matchId: row.match_id,
    scoreA: row.score_a,
    scoreB: row.score_b,
    actualA: row.actual_a,
    actualB: row.actual_b,
    matchStatus: row.status,
    points: row.status === "finished" ? calculatePoints(row.actual_a, row.actual_b, row.score_a, row.score_b) : null,
    createdAt: row.created_at
  }));
  res.json({ predictions: rows });
});

app.post("/api/predictions", requireAuth, (req, res, next) => {
  try {
    if (req.user.role === "admin") return res.status(403).json({ error: "حساب المدير لا يشارك في التوقعات." });
    const matchId = Number(req.body.matchId);
    const scoreA = requireNonNegativeInteger(req.body.scoreA, "توقع الفريق الأول");
    const scoreB = requireNonNegativeInteger(req.body.scoreB, "توقع الفريق الثاني");
    const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);

    if (!match) return res.status(404).json({ error: "المباراة غير موجودة." });
    if (match.status !== "open") return res.status(400).json({ error: "تم إغلاق التوقع لهذه المباراة." });

    const info = db.prepare(`
      INSERT INTO predictions (user_id, match_id, score_a, score_b)
      VALUES (?, ?, ?, ?)
    `).run(req.user.id, matchId, scoreA, scoreB);

    res.status(201).json({ prediction: mapPrediction(db.prepare("SELECT * FROM predictions WHERE id = ?").get(info.lastInsertRowid)) });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "تم إرسال توقعك لهذه المباراة ولا يمكن تعديله." });
    }
    next(error);
  }
});

app.get("/api/rankings", requireAuth, (req, res) => {
  res.json({ rankings: rankingRows() });
});

app.get("/api/groups", requireAuth, (req, res) => {
  res.json({ groups: groupsWithTeams() });
});

app.get("/api/group-predictions/me", requireAuth, (req, res) => {
  res.json({ predictions: groupPredictionRows(req.user.id) });
});

app.post("/api/group-predictions", requireAuth, (req, res, next) => {
  try {
    if (req.user.role === "admin") return res.status(403).json({ error: "حساب المدير لا يشارك في توقعات المجموعات." });
    const groupId = Number(req.body.groupId);
    const orderedTeamIds = Array.isArray(req.body.orderedTeamIds) ? req.body.orderedTeamIds.map(Number) : [];
    const group = db.prepare("SELECT * FROM groups WHERE id = ?").get(groupId);
    const teams = db.prepare("SELECT id FROM group_teams WHERE group_id = ? ORDER BY initial_position").all(groupId);
    const validTeamIds = new Set(teams.map((team) => team.id));

    if (!group) return res.status(404).json({ error: "المجموعة غير موجودة." });
    if (group.status !== "open") return res.status(400).json({ error: "تم إغلاق توقع هذه المجموعة." });
    if (orderedTeamIds.length !== 4 || new Set(orderedTeamIds).size !== 4 || orderedTeamIds.some((id) => !validTeamIds.has(id))) {
      return res.status(400).json({ error: "يجب ترتيب الفرق الأربعة داخل نفس المجموعة." });
    }

    const insertPrediction = db.prepare(`
      INSERT INTO group_predictions (user_id, group_id, team_id, predicted_position)
      VALUES (?, ?, ?, ?)
    `);
    const save = db.transaction(() => {
      orderedTeamIds.forEach((teamId, index) => {
        insertPrediction.run(req.user.id, groupId, teamId, index + 1);
      });
    });
    save();
    res.status(201).json({ predictions: groupPredictionRows(req.user.id).filter((prediction) => prediction.groupId === groupId) });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "تم إرسال توقعك لهذه المجموعة ولا يمكن تعديله." });
    }
    next(error);
  }
});

app.patch("/api/admin/groups/:id", requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare("SELECT * FROM groups WHERE id = ?").get(groupId);
  if (!group) return res.status(404).json({ error: "المجموعة غير موجودة." });

  const name = String(req.body.name || group.name).trim();
  const status = ["open", "closed", "finished"].includes(req.body.status) ? req.body.status : group.status;
  const teams = Array.isArray(req.body.teams) ? req.body.teams : [];
  if (teams.length !== 4) return res.status(400).json({ error: "كل مجموعة يجب أن تحتوي على 4 فرق." });

  const finalPositions = teams.map((team) => Number(team.finalPosition));
  if (status === "finished" && (new Set(finalPositions).size !== 4 || finalPositions.some((position) => ![1, 2, 3, 4].includes(position)))) {
    return res.status(400).json({ error: "يجب تحديد ترتيب نهائي صحيح من 1 إلى 4 قبل اعتماد المجموعة." });
  }

  const updateGroup = db.prepare("UPDATE groups SET name = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
  const updateTeam = db.prepare(`
    UPDATE group_teams
    SET team_name = ?, initial_position = ?, final_position = ?
    WHERE id = ? AND group_id = ?
  `);
  const save = db.transaction(() => {
    updateGroup.run(name, status, groupId);
    teams.forEach((team, index) => {
      const teamName = String(team.name || "").trim();
      const teamId = Number(team.id);
      const initialPosition = index + 1;
      const finalPosition = team.finalPosition ? Number(team.finalPosition) : initialPosition;
      if (!teamName) throw new Error("اكتب أسماء الفرق الأربعة.");
      updateTeam.run(teamName, initialPosition, finalPosition, teamId, groupId);
    });
  });

  try {
    save();
    res.json({ group: groupsWithTeams().find((item) => item.id === groupId) });
  } catch (error) {
    res.status(400).json({ error: error.message.includes("UNIQUE") ? "لا يمكن تكرار ترتيب نهائي داخل نفس المجموعة." : error.message });
  }
});

app.get("/api/admin/users", requireAdmin, (req, res) => {
  const users = db.prepare("SELECT id, name, username, role, created_at FROM users ORDER BY created_at DESC").all().map(publicUser);
  res.json({ users, rankings: rankingRows() });
});

app.get("/api/admin/group-predictions", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT gp.*, u.name AS user_name, gt.team_name, gt.final_position, g.code, g.status
    FROM group_predictions gp
    JOIN users u ON u.id = gp.user_id
    JOIN group_teams gt ON gt.id = gp.team_id
    JOIN groups g ON g.id = gp.group_id
    ORDER BY gp.created_at DESC, g.code, gp.predicted_position
  `).all().map((row) => ({
    id: row.id,
    userName: row.user_name,
    groupCode: row.code,
    teamName: row.team_name,
    predictedPosition: row.predicted_position,
    finalPosition: row.final_position,
    points: row.status === "finished" && row.final_position ? calculateGroupTeamPoints(row.final_position, row.predicted_position) : null,
    createdAt: row.created_at
  }));
  res.json({ predictions: rows });
});

app.get("/api/admin/predictions", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, u.name AS user_name, m.team_a, m.team_b, m.score_a AS actual_a, m.score_b AS actual_b, m.status
    FROM predictions p
    JOIN users u ON u.id = p.user_id
    JOIN matches m ON m.id = p.match_id
    ORDER BY p.created_at DESC
  `).all().map((row) => ({
    id: row.id,
    userName: row.user_name,
    matchId: row.match_id,
    matchName: `${row.team_a} - ${row.team_b}`,
    scoreA: row.score_a,
    scoreB: row.score_b,
    points: row.status === "finished" ? calculatePoints(row.actual_a, row.actual_b, row.score_a, row.score_b) : null,
    createdAt: row.created_at
  }));
  res.json({ predictions: rows });
});

app.use((error, req, res, next) => {
  const status = error.statusCode || 500;
  res.status(status).json({ error: status === 500 ? "حدث خطأ في السيرفر." : error.message });
});

app.listen(port, () => {
  console.log(`Golden Clash app is running on http://localhost:${port}`);
});

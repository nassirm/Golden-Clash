const $ = (id) => document.getElementById(id);
let currentUser = null;
let currentView = "dashboardView";

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "حدث خطأ غير متوقع.");
  return data;
}

function statusBadge(status) {
  if (status === "finished") return '<span class="badge green">منتهية</span>';
  if (status === "closed") return '<span class="badge red">مغلقة</span>';
  return '<span class="badge gold">مفتوحة</span>';
}

function formatDate(value) {
  if (!value) return "بدون موعد";
  return new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function message(text) {
  $("authMessage").textContent = text || "";
}

async function boot() {
  const { user } = await api("/api/me");
  currentUser = user;
  await renderApp();
}

async function renderApp() {
  $("authScreen").classList.toggle("hidden", !!currentUser);
  $("appScreen").classList.toggle("hidden", !currentUser);
  document.body.classList.toggle("is-admin", !!currentUser && currentUser.role === "admin");
  if (!currentUser) return;

  $("sessionName").textContent = currentUser.name;
  $("sessionRole").textContent = currentUser.role === "admin" ? "مدير" : "مستخدم";
  await Promise.all([
    renderDashboard(),
    renderPredictions(),
    renderGroupPredictions(),
    renderRanking(),
    renderAdminMatches(),
    renderAdminResults(),
    renderAdminGroups(),
    renderAdminUsers(),
    renderAdminPredictions()
  ]);
  switchView(currentView);
}

async function loadCommon() {
  const [matchesData, rankingData] = await Promise.all([
    api("/api/matches"),
    api("/api/rankings")
  ]);
  return { matches: matchesData.matches, rankings: rankingData.rankings };
}

async function renderDashboard() {
  const { matches, rankings } = await loadCommon();
  const predictions = currentUser.role === "admin"
    ? await api("/api/admin/predictions").then((data) => data.predictions)
    : await api("/api/predictions/me").then((data) => data.predictions);
  const open = matches.filter((match) => match.status === "open").length;
  const finished = matches.filter((match) => match.status === "finished").length;

  $("dashboardView").innerHTML = `
    <div class="section-head">
      <div><h2>الرئيسية</h2><p class="muted">ملخص سريع للمنافسة الحالية.</p></div>
    </div>
    <div class="grid four">
      <div class="card"><span class="muted tiny">المباريات المفتوحة</span><h2>${open}</h2></div>
      <div class="card"><span class="muted tiny">المباريات المنتهية</span><h2>${finished}</h2></div>
      <div class="card"><span class="muted tiny">${currentUser.role === "admin" ? "كل التوقعات" : "توقعاتي"}</span><h2>${predictions.length}</h2></div>
      <div class="card"><span class="muted tiny">المتصدر</span><h2>${rankings[0] ? rankings[0].name : "-"}</h2></div>
    </div>
    <div class="grid two" style="margin-top:12px">
      <div class="card">
        <h3>آخر المباريات</h3>
        ${matches.slice().reverse().slice(0, 5).map((match) => `<p><strong>${match.teamA}</strong> ضد <strong>${match.teamB}</strong> ${statusBadge(match.status)}</p>`).join("") || '<div class="empty">لا توجد مباريات بعد.</div>'}
      </div>
      <div class="card">
        <h3>أفضل الترتيب</h3>
        ${rankings.slice(0, 5).map((user, index) => `<p><span class="badge">${index + 1}</span> ${user.name} - <strong>${user.total}</strong> نقطة</p>`).join("") || '<div class="empty">لا يوجد مستخدمون بعد.</div>'}
      </div>
    </div>`;
}

async function renderPredictions() {
  const [{ matches }, { predictions }] = await Promise.all([
    api("/api/matches"),
    currentUser.role === "admin" ? Promise.resolve({ predictions: [] }) : api("/api/predictions/me")
  ]);
  if (currentUser.role === "admin") {
    $("predictionsView").innerHTML = '<div class="empty">حساب المدير لإدارة المنافسة فقط ولا يشارك في التوقعات.</div>';
    return;
  }

  const mine = new Map(predictions.map((prediction) => [prediction.matchId, prediction]));
  $("predictionsView").innerHTML = `
    <div class="section-head"><div><h2>توقعاتي</h2><p class="muted">أرسل توقعك مرة واحدة فقط لكل مباراة.</p></div></div>
    <div class="grid">
      ${matches.map((match) => {
        const prediction = mine.get(match.id);
        const locked = !!prediction;
        const closed = match.status !== "open";
        
        let resultAndPointsHTML = "";
        if (prediction) {
          if (match.status === "finished") {
            resultAndPointsHTML = `
              <div class="tiny" style="margin-top:8px; border-top:1px dashed #ddd; padding-top:4px;">
                <div>النتيجة الفعلية: <strong>${prediction.actualA} - ${prediction.actualB}</strong></div>
                <div>النقاط: <strong style="color:#198754;">${prediction.points ?? 0} نقطة</strong></div>
              </div>`;
          } else if (match.status === "closed") {
            resultAndPointsHTML = `
              <div class="tiny" style="margin-top:8px; border-top:1px dashed #ddd; padding-top:4px;">
                <div>النتيجة الفعلية: <strong>لم تُعتمد بعد</strong></div>
                <div>النقاط: <span class="muted">بانتظار انتهاء المباراة</span></div>
              </div>`;
          }
        }

        return `
          <div class="card match-card">
            <div>
              <div class="teams">${match.teamA} <span class="muted">ضد</span> ${match.teamB}</div>
              <div class="date-line tiny">${formatDate(match.kickoffAt)} · ${statusBadge(match.status)}</div>
              ${prediction ? `<div class="tiny" style="margin-top:8px">توقعك: <strong>${prediction.scoreA} - ${prediction.scoreB}</strong></div>` : ""}
              ${resultAndPointsHTML}
            </div>
            <form class="prediction-box" data-match-id="${match.id}">
              <input name="scoreA" type="number" min="0" value="${prediction ? prediction.scoreA : ""}" ${locked || closed ? "disabled" : ""} placeholder="0" required>
              <span class="vs">-</span>
              <input name="scoreB" type="number" min="0" value="${prediction ? prediction.scoreB : ""}" ${locked || closed ? "disabled" : ""} placeholder="0" required>
              <button class="${locked ? "btn-ghost" : "btn-primary"}" type="submit" ${locked || closed ? "disabled" : ""}>${locked ? "تم الإرسال" : closed ? "مغلقة" : "إرسال التوقع"}</button>
            </form>
          </div>`;
      }).join("") || '<div class="empty">لم يضف المدير أي مباراة بعد.</div>'}
    </div>`;
  document.querySelectorAll(".prediction-box").forEach((form) => form.addEventListener("submit", submitPrediction));
}

async function submitPrediction(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api("/api/predictions", {
      method: "POST",
      body: JSON.stringify({
        matchId: Number(form.dataset.matchId),
        scoreA: Number(form.scoreA.value),
        scoreB: Number(form.scoreB.value)
      })
    });
    await renderApp();
  } catch (error) {
    alert(error.message);
  }
}

async function renderGroupPredictions() {
  const [{ groups }, { predictions }] = await Promise.all([
    api("/api/groups"),
    currentUser.role === "admin" ? Promise.resolve({ predictions: [] }) : api("/api/group-predictions/me")
  ]);
  if (currentUser.role === "admin") {
    $("groupPredictionsView").innerHTML = '<div class="empty">حساب المدير لإدارة المجموعات فقط ولا يشارك في توقع ترتيبها.</div>';
    return;
  }

  const predictionGroups = new Map();
  predictions.forEach((prediction) => {
    if (!predictionGroups.has(prediction.groupId)) predictionGroups.set(prediction.groupId, []);
    predictionGroups.get(prediction.groupId).push(prediction);
  });

  $("groupPredictionsView").innerHTML = `
    <div class="section-head"><div><h2>توقع ترتيب المجموعات</h2><p class="muted">رتب فرق كل مجموعة مرة واحدة فقط. المركز الصحيح = 4 نقاط، فرق مركز واحد = 3 نقاط.</p></div></div>
    <div class="grid three">
      ${groups.map((group) => {
        const saved = predictionGroups.get(group.id);
        const locked = !!saved;
        const closed = group.status !== "open";
        const orderedTeams = saved
          ? saved.slice().sort((a, b) => a.predictedPosition - b.predictedPosition).map((prediction) => ({ id: prediction.teamId, name: prediction.teamName }))
          : group.teams.slice().sort((a, b) => a.initialPosition - b.initialPosition);

        return `
          <form class="card group-prediction-form" data-group-id="${group.id}">
            <div class="section-head">
              <div><h3>${group.name}</h3><p class="tiny muted">Group ${group.code} · ${statusBadge(group.status)}</p></div>
              ${locked ? '<span class="badge green">تم الإرسال</span>' : ""}
            </div>
            <div class="group-list">
              ${[1, 2, 3, 4].map((position) => {
                const selectedId = orderedTeams[position - 1]?.id || "";
                return `
                  <div class="group-row">
                    <div class="group-position">${position}</div>
                    <select name="position${position}" ${locked || closed ? "disabled" : ""} required>
                      <option value="">اختر الفريق</option>
                      ${group.teams.map((team) => `<option value="${team.id}" ${Number(selectedId) === Number(team.id) ? "selected" : ""}>${team.name}</option>`).join("")}
                    </select>
                  </div>`;
              }).join("")}
            </div>
            ${saved && group.status === "finished" ? `<p class="tiny muted">نقاط هذه المجموعة: <strong>${saved.reduce((sum, item) => sum + (item.points || 0), 0)}</strong></p>` : ""}
            <div class="group-actions"><button class="${locked ? "btn-ghost" : "btn-primary"}" type="submit" ${locked || closed ? "disabled" : ""}>${locked ? "تم حفظ التوقع" : closed ? "مغلقة" : "إرسال ترتيب المجموعة"}</button></div>
          </form>`;
      }).join("")}
    </div>`;

  document.querySelectorAll(".group-prediction-form").forEach((form) => form.addEventListener("submit", submitGroupPrediction));
}

async function submitGroupPrediction(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const orderedTeamIds = [1, 2, 3, 4].map((position) => Number(form[`position${position}`].value));
  if (new Set(orderedTeamIds).size !== 4 || orderedTeamIds.some((id) => !id)) {
    alert("اختر الفرق الأربعة بدون تكرار.");
    return;
  }

  try {
    await api("/api/group-predictions", {
      method: "POST",
      body: JSON.stringify({ groupId: Number(form.dataset.groupId), orderedTeamIds })
    });
    await renderApp();
  } catch (error) {
    alert(error.message);
  }
}

async function renderRanking() {
  const { rankings } = await api("/api/rankings");
  $("rankingView").innerHTML = `
    <div class="section-head"><div><h2>الترتيب</h2><p class="muted">النقاط تحسب من السيرفر بعد اعتماد نتيجة المباراة.</p></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>المركز</th><th>المستخدم</th><th>المجموع</th><th>نقاط المباريات</th><th>نقاط المجموعات</th></tr></thead>
        <tbody>${rankings.map((user, index) => `<tr class="ranking-row"><td>${index + 1}</td><td>${user.name}</td><td>${user.total}</td><td>${user.matchTotal || 0}</td><td>${user.groupTotal || 0}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">لا يوجد ترتيب بعد.</td></tr>'}</tbody>
      </table>
    </div>
    <p class="tiny muted">النظام: 3 نقاط للنتيجة الدقيقة، نقطتان للحالات القريبة المحددة، نقطة لحالة المباراة فقط، نصف نقطة للترضية عند تغير الحالة بهدف واحد، والنتيجة الدقيقة لأكثر من 5 أهداف تمنح مجموع أهداف المباراة.</p>`;
}

async function renderAdminMatches() {
  if (currentUser.role !== "admin") return;
  const { matches } = await api("/api/matches");
  $("adminMatchesView").innerHTML = `
    <div class="section-head"><div><h2>إضافة مباراة</h2><p class="muted">أنشئ مباراة جديدة لتظهر للمتسابقين.</p></div></div>
    <form id="matchForm" class="card grid two">
      <input name="teamA" placeholder="الفريق الأول" required>
      <input name="teamB" placeholder="الفريق الثاني" required>
      <input name="kickoffAt" type="datetime-local">
      <select name="status">
        <option value="open">مفتوحة للتوقع</option>
        <option value="closed">مغلقة مؤقتا</option>
      </select>
      <button class="btn-primary" type="submit">إضافة المباراة</button>
    </form>
    <div class="table-wrap" style="margin-top:14px">
      <table>
        <thead><tr><th>المباراة</th><th>الموعد</th><th>الحالة</th><th>إجراء</th></tr></thead>
        <tbody>${matches.map((match) => `<tr><td>${match.teamA} ضد ${match.teamB}</td><td>${formatDate(match.kickoffAt)}</td><td>${statusBadge(match.status)}</td><td><button class="btn-red tiny delete-match" data-id="${match.id}">حذف</button></td></tr>`).join("") || '<tr><td colspan="4" class="empty">لا توجد مباريات.</td></tr>'}</tbody>
      </table>
    </div>`;
  $("matchForm").addEventListener("submit", addMatch);
  document.querySelectorAll(".delete-match").forEach((button) => button.addEventListener("click", deleteMatch));
}

async function addMatch(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api("/api/matches", {
      method: "POST",
      body: JSON.stringify({
        teamA: form.teamA.value,
        teamB: form.teamB.value,
        kickoffAt: form.kickoffAt.value ? new Date(form.kickoffAt.value).toISOString() : null,
        status: form.status.value
      })
    });
    form.reset();
    await renderApp();
  } catch (error) {
    alert(error.message);
  }
}

async function deleteMatch(event) {
  if (!confirm("هل تريد حذف هذه المباراة؟ سيتم حذف توقعاتها أيضا.")) return;
  await api(`/api/matches/${event.currentTarget.dataset.id}`, { method: "DELETE" });
  await renderApp();
}

async function renderAdminResults() {
  if (currentUser.role !== "admin") return;
  const { matches } = await api("/api/matches");
  $("adminResultsView").innerHTML = `
    <div class="section-head"><div><h2>نتائج المباريات</h2><p class="muted">اعتمد النتيجة ليتم احتساب النقاط في الترتيب.</p></div></div>
    <div class="grid">
      ${matches.map((match) => `
        <form class="card result-form" data-match-id="${match.id}">
          <div class="section-head">
            <div><h3>${match.teamA} ضد ${match.teamB}</h3><p class="tiny muted">${formatDate(match.kickoffAt)} · ${statusBadge(match.status)}</p></div>
            <select name="status" style="max-width:180px">
              <option value="open" ${match.status === "open" ? "selected" : ""}>مفتوحة</option>
              <option value="closed" ${match.status === "closed" ? "selected" : ""}>مغلقة</option>
              <option value="finished" ${match.status === "finished" ? "selected" : ""}>منتهية</option>
            </select>
          </div>
          <div class="score-inputs">
            <label><span class="tiny muted">${match.teamA}</span><input name="scoreA" type="number" min="0" value="${match.scoreA ?? 0}"></label>
            <span class="vs">-</span>
            <label><span class="tiny muted">${match.teamB}</span><input name="scoreB" type="number" min="0" value="${match.scoreB ?? 0}"></label>
          </div>
          <div class="footer-actions"><button class="btn-green" type="submit">حفظ واعتماد</button></div>
        </form>`).join("") || '<div class="empty">أضف مباراة أولا.</div>'}
    </div>`;
  document.querySelectorAll(".result-form").forEach((form) => form.addEventListener("submit", saveResult));
}

async function saveResult(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api(`/api/matches/${form.dataset.matchId}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: form.status.value,
        scoreA: Number(form.scoreA.value),
        scoreB: Number(form.scoreB.value)
      })
    });
    await renderApp();
  } catch (error) {
    alert(error.message);
  }
}

async function renderAdminGroups() {
  if (currentUser.role !== "admin") return;
  const { groups } = await api("/api/groups");
  $("adminGroupsView").innerHTML = `
    <div class="section-head"><div><h2>إدارة المجموعات</h2><p class="muted">عدّل فرق كل مجموعة واعتمد الترتيب النهائي. عند جعل المجموعة منتهية تدخل نقاطها في الترتيب العام.</p></div></div>
    <div class="grid three">
      ${groups.map((group) => `
        <form class="card admin-group-form" data-group-id="${group.id}">
          <div class="section-head">
            <div>
              <h3>${group.name}</h3>
              <p class="tiny muted">Group ${group.code}</p>
            </div>
            <select name="status" style="max-width:160px">
              <option value="open" ${group.status === "open" ? "selected" : ""}>مفتوحة</option>
              <option value="closed" ${group.status === "closed" ? "selected" : ""}>مغلقة</option>
              <option value="finished" ${group.status === "finished" ? "selected" : ""}>منتهية</option>
            </select>
          </div>
          <input name="name" value="${group.name}" placeholder="اسم المجموعة" required>
          <div class="group-list">
            ${group.teams.map((team, index) => `
              <div class="group-admin-row">
                <div class="group-position">${index + 1}</div>
                <input name="teamName" data-team-id="${team.id}" value="${team.name}" placeholder="اسم الفريق" required>
                <select name="finalPosition" aria-label="الترتيب النهائي">
                  ${[1, 2, 3, 4].map((position) => `<option value="${position}" ${Number(team.finalPosition || team.initialPosition) === position ? "selected" : ""}>نهائي ${position}</option>`).join("")}
                </select>
              </div>`).join("")}
          </div>
          <div class="group-actions"><button class="btn-green" type="submit">حفظ المجموعة</button></div>
        </form>`).join("")}
    </div>`;
  document.querySelectorAll(".admin-group-form").forEach((form) => form.addEventListener("submit", saveAdminGroup));
}

async function saveAdminGroup(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const teamInputs = Array.from(form.querySelectorAll('input[name="teamName"]'));
  const positionSelects = Array.from(form.querySelectorAll('select[name="finalPosition"]'));
  const teams = teamInputs.map((input, index) => ({
    id: Number(input.dataset.teamId),
    name: input.value,
    finalPosition: Number(positionSelects[index].value)
  }));

  if (new Set(teams.map((team) => team.finalPosition)).size !== 4) {
    alert("لا يمكن تكرار مركز نهائي داخل نفس المجموعة.");
    return;
  }

  try {
    await api(`/api/admin/groups/${form.dataset.groupId}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: form.name.value,
        status: form.status.value,
        teams
      })
    });
    await renderApp();
  } catch (error) {
    alert(error.message);
  }
}

async function renderAdminUsers() {
  if (currentUser.role !== "admin") return;
  const { users, rankings } = await api("/api/admin/users");
  const scoreById = new Map(rankings.map((user) => [user.id, user.total]));
  $("adminUsersView").innerHTML = `
    <div class="section-head"><div><h2>المستخدمون</h2><p class="muted">كل الحسابات المسجلة.</p></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الصلاحية</th><th>النقاط</th></tr></thead>
        <tbody>${users.map((user) => `<tr><td>${user.name}</td><td>${user.username}</td><td>${user.role === "admin" ? "مدير" : "مستخدم"}</td><td>${scoreById.get(user.id) ?? "-"}</td></tr>`).join("")}</tbody>
      </table>
    </div>`;
}

async function renderAdminPredictions() {
  if (currentUser.role !== "admin") return;
  const [{ predictions }, groupData] = await Promise.all([
    api("/api/admin/predictions"),
    api("/api/admin/group-predictions")
  ]);
  $("adminPredictionsView").innerHTML = `
    <div class="section-head"><div><h2>كل التوقعات</h2><p class="muted">متابعة توقعات المتسابقين والنقاط بعد اعتماد النتائج.</p></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>المتسابق</th><th>المباراة</th><th>التوقع</th><th>النقاط</th><th>الوقت</th></tr></thead>
        <tbody>${predictions.map((prediction) => `<tr><td>${prediction.userName}</td><td>${prediction.matchName}</td><td>${prediction.scoreA} - ${prediction.scoreB}</td><td>${prediction.points ?? "بانتظار النتيجة"}</td><td>${formatDate(prediction.createdAt)}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">لا توجد توقعات بعد.</td></tr>'}</tbody>
      </table>
    </div>
    <div class="section-head" style="margin-top:18px"><div><h2>توقعات المجموعات</h2><p class="muted">كل صف يمثل فريقا داخل توقع مجموعة.</p></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>المتسابق</th><th>المجموعة</th><th>الفريق</th><th>توقع المركز</th><th>المركز النهائي</th><th>النقاط</th></tr></thead>
        <tbody>${groupData.predictions.map((prediction) => `<tr><td>${prediction.userName}</td><td>${prediction.groupCode}</td><td>${prediction.teamName}</td><td>${prediction.predictedPosition}</td><td>${prediction.finalPosition ?? "-"}</td><td>${prediction.points ?? "بانتظار الترتيب النهائي"}</td></tr>`).join("") || '<tr><td colspan="6" class="empty">لا توجد توقعات مجموعات بعد.</td></tr>'}</tbody>
      </table>
    </div>`;
}

function switchView(id) {
  currentView = id;
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === id));
  document.querySelectorAll(".nav-btn").forEach((button) => button.classList.toggle("active", button.dataset.view === id));
}

$("loginTab").addEventListener("click", () => {
  $("loginTab").classList.add("active");
  $("registerTab").classList.remove("active");
  $("loginForm").classList.remove("hidden");
  $("registerForm").classList.add("hidden");
  message("");
});
$("registerTab").addEventListener("click", () => {
  $("registerTab").classList.add("active");
  $("loginTab").classList.remove("active");
  $("registerForm").classList.remove("hidden");
  $("loginForm").classList.add("hidden");
  message("");
});
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const { user } = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: $("loginUsername").value, password: $("loginPassword").value })
    });
    currentUser = user;
    await renderApp();
  } catch (error) {
    message(error.message);
  }
});
$("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const { user } = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name: $("registerName").value, username: $("registerUsername").value, password: $("registerPassword").value })
    });
    currentUser = user;
    await renderApp();
  } catch (error) {
    message(error.message);
  }
});
$("logoutBtn").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" });
  currentUser = null;
  currentView = "dashboardView";
  await renderApp();
});
document.querySelectorAll(".nav-btn").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));

boot().catch((error) => {
  message(error.message);
});

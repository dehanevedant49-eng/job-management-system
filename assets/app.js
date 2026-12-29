(() => {
  "use strict";

  const root = document.getElementById("app");
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  const state = { user: null, data: null, page: "overview", role: "admin", search: "", status: "all", priority: "all", employee: "all", toastTimer: null };
  const icon = (name) => ({ overview: "◫", jobs: "▤", team: "♙", reports: "▥", settings: "⚙", bell: "♢", menu: "☰", search: "⌕", plus: "+" })[name] || "•";
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const initials = (name) => String(name || "J").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const prettyRole = (role) => role ? role[0].toUpperCase() + role.slice(1) : "";
  const dateLabel = (date) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
  const safeDate = (date) => date ? String(date).slice(0, 10) : "";
  const statusClass = (status) => String(status || "").toLowerCase().replace(/\s+/g, "-");
  const assignments = () => state.data?.assignments || [];
  const users = () => state.data?.users || [];

  async function api(action, { method = "GET", body, form, query } = {}) {
    const parameters = new URLSearchParams({ action });
    Object.entries(query || {}).forEach(([key, value]) => parameters.set(key, String(value)));
    const options = { method, credentials: "same-origin", headers: { "X-CSRF-Token": csrf } };
    if (form) options.body = form;
    else if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    const response = await fetch(`api.php?${parameters.toString()}`, options);
    let result;
    try { result = await response.json(); } catch { throw new Error("The server returned an invalid response."); }
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  }

  async function submitSettings(event) {
    event.preventDefault();
    try {
      await api("save_settings", { method: "POST", body: Object.fromEntries(new FormData(event.currentTarget)) });
      state.data = await api("dashboard");
      toast("Workspace settings saved.");
      render();
    } catch (error) { toast(error.message, "error"); }
  }

  function toast(message, type = "success") {
    let stack = document.querySelector(".toast-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "toast-stack";
      document.body.append(stack);
    }
    const item = document.createElement("div");
    item.className = `toast ${type}`;
    item.textContent = message;
    stack.append(item);
    window.setTimeout(() => item.remove(), 3600);
  }

  function showLogin(setupRequired = false) {
    if (setupRequired) {
      root.innerHTML = `<div class="login-wrap">
        <section class="login-visual"><div class="login-brand"><span class="brand-mark">J</span> juno</div>
          <div class="hero-copy"><span class="hero-eyebrow">One workspace. Every outcome.</span><h1>Make great work happen.</h1>
          <p>Bring your people, projects, and progress together in one clear place.</p>
          <div class="hero-stat"><div><strong>01</strong><span>Set up your workspace</span></div><div><strong>∞</strong><span>Room to grow</span></div></div></div>
          <div class="visual-footer">A simpler way to get work done.</div></section>
        <section class="login-panel"><span class="brand-mark">J</span><h2 style="margin-top:24px">Set up your workspace</h2>
          <p>Create the first administrator account to get started. This one-time setup closes automatically after account creation.</p>
          <form id="setup-form"><div id="login-error"></div>
            <div class="field"><label for="setup-name">Your name</label><input id="setup-name" name="name" required autocomplete="name" placeholder="Alex Morgan"></div>
            <div class="field"><label for="setup-email">Work email</label><input id="setup-email" name="email" type="email" required autocomplete="email" placeholder="you@company.com"></div>
            <div class="field"><label for="setup-password">Password <span class="muted">(10+ characters)</span></label><input id="setup-password" name="password" type="password" required minlength="10" autocomplete="new-password" placeholder="Create a strong password"></div>
            <button class="button full" type="submit">Create administrator account <span>→</span></button>
          </form><div class="form-note">Your password is encrypted before it's stored.</div></section></div>`;
      document.getElementById("setup-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = event.currentTarget.querySelector("button");
        button.disabled = true;
        try {
          const data = Object.fromEntries(new FormData(event.currentTarget));
          const result = await api("setup", { method: "POST", body: data });
          state.user = result.user;
          await loadDashboard();
        } catch (error) { showError(error); button.disabled = false; }
      });
      return;
    }

    root.innerHTML = `<div class="login-wrap">
      <section class="login-visual"><div class="login-brand"><span class="brand-mark">J</span> juno</div>
        <div class="hero-copy"><span class="hero-eyebrow">One workspace. Every outcome.</span><h1>Make great work happen.</h1>
        <p>Bring your people, projects, and progress together in one clear place. A calmer, clearer way to manage the work that moves you forward.</p>
        <div class="hero-stat"><div><strong>All in one</strong><span>Jobs, teams &amp; reports</span></div><div><strong>On track</strong><span>Progress at a glance</span></div></div></div>
        <div class="visual-footer">A simpler way to get work done.</div></section>
      <section class="login-panel"><span class="brand-mark">J</span><h2 style="margin-top:24px">Welcome back</h2>
        <p>Sign in to your workspace and pick up where you left off.</p>
        <div class="role-tabs" role="tablist" aria-label="Account type">
          ${["admin", "manager", "employee"].map((role) => `<button class="role-tab ${state.role === role ? "active" : ""}" role="tab" aria-selected="${state.role === role}" data-role="${role}">${prettyRole(role)}</button>`).join("")}
        </div>
        <form id="login-form"><div id="login-error"></div>
          <div class="field"><label for="login-email">Email address</label><input id="login-email" name="email" type="email" required autocomplete="username" placeholder="you@company.com"></div>
          <div class="field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" required autocomplete="current-password" placeholder="Enter your password"></div>
          <button class="button full" type="submit">Sign in <span>→</span></button>
        </form><div class="form-note">Your account type should match the role assigned by your administrator.</div></section></div>`;
    root.querySelectorAll("[data-role]").forEach((button) => button.addEventListener("click", () => {
      state.role = button.dataset.role;
      root.querySelectorAll("[data-role]").forEach((item) => {
        item.classList.toggle("active", item.dataset.role === state.role);
        item.setAttribute("aria-selected", String(item.dataset.role === state.role));
      });
    }));
    document.getElementById("login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("button");
      button.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(event.currentTarget));
        const result = await api("login", { method: "POST", body: { ...body, role: state.role } });
        state.user = result.user;
        state.page = "overview";
        await loadDashboard();
      } catch (error) { showError(error); button.disabled = false; }
    });
  }

  function showError(error) {
    const target = document.getElementById("login-error");
    if (target) target.innerHTML = `<div class="form-error" role="alert">${esc(error.message)}</div>`;
    else toast(error.message, "error");
  }

  async function loadDashboard() {
    try {
      state.data = await api("dashboard");
      state.user = state.data.user || state.user;
      render();
    } catch (error) {
      root.innerHTML = `<div class="login-wrap"><section class="login-panel"><span class="brand-mark">!</span><h2 style="margin-top:24px">Workspace unavailable</h2><p>${esc(error.message)}</p><button class="button secondary" onclick="location.reload()">Try again</button></section></div>`;
    }
  }

  const navLinks = [
    { id: "overview", label: "Overview", icon: "overview", roles: ["admin", "manager", "employee"] },
    { id: "jobs", label: "Jobs", icon: "jobs", roles: ["admin", "manager", "employee"] },
    { id: "team", label: "Team", icon: "team", roles: ["admin", "manager"] },
    { id: "reports", label: "Reports", icon: "reports", roles: ["admin", "manager"] },
    { id: "profile", label: "My profile", icon: "settings", roles: ["admin", "manager", "employee"] },
    { id: "settings", label: "Settings", icon: "settings", roles: ["admin"] },
  ];

  function render() {
    if (!state.user) return showLogin();
    const user = state.user;
    const title = ({ overview: "Overview", jobs: "Jobs", team: "Team", reports: "Reports", profile: "My profile", settings: "Settings", notifications: "Notifications" })[state.page] || "Overview";
    root.innerHTML = `<div class="dashboard">
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-brand"><span class="brand-mark">J</span> ${esc(state.data.settings?.workspace_name || "Juno")}</div>
        <div class="nav-caption">Workspace</div><nav class="nav-list">
          ${navLinks.filter((item) => item.roles.includes(user.role)).map((item) => `<button class="nav-link ${state.page === item.id ? "active" : ""}" data-page="${item.id}"><span class="nav-icon">${icon(item.icon)}</span>${item.label}</button>`).join("")}
        </nav>
        <div class="nav-caption" style="margin-top:20px">Account</div><nav class="nav-list">
          <button class="nav-link ${state.page === "notifications" ? "active" : ""}" data-page="notifications"><span class="nav-icon">${icon("bell")}</span>Notifications${state.data.unread_count ? `<span class="nav-count">${state.data.unread_count}</span>` : ""}</button>
          <button class="nav-link" data-action="logout"><span class="nav-icon">↪</span>Sign out</button>
        </nav>
        <div class="sidebar-bottom"><div class="help-card"><strong>Need a hand?</strong><p>Keep your team in sync and your projects moving forward.</p><button data-page="reports">Explore your reports →</button></div>
          <div class="user-mini"><span class="avatar">${esc(initials(user.name))}</span><div class="user-mini-copy"><strong>${esc(user.name)}</strong><span>${esc(prettyRole(user.role))}</span></div><button class="icon-button" title="My profile" data-page="profile">⋯</button></div></div>
      </aside>
      <main class="main-area">
        <header class="topbar"><button class="icon-button mobile-menu" data-action="menu" aria-label="Open navigation">${icon("menu")}</button>
          <div class="topbar-title"><h1>${title}</h1><p>${esc(prettyRole(user.role))} workspace · ${new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p></div>
          <label class="top-search"><span class="search-symbol">${icon("search")}</span><input id="global-search" type="search" value="${esc(state.search)}" placeholder="Search jobs, people…" aria-label="Search jobs and people"></label>
          <div class="top-actions"><button class="icon-button" title="Notifications" data-page="notifications">${icon("bell")}${state.data.unread_count ? `<span class="nav-count" style="position:absolute;top:-5px;right:-5px">${state.data.unread_count}</span>` : ""}</button>
          <span class="avatar">${esc(initials(user.name))}</span></div></header>
        <div class="page-content">${renderPage()}</div>
      </main></div>`;
    bindEvents();
    if (state.page === "overview" || state.page === "reports") requestAnimationFrame(drawCharts);
  }

  function statCard(label, value, detail, symbol) {
    return `<article class="stat-card"><div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon">${symbol}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${detail}</div></article>`;
  }

  function renderOverview() {
    const rows = assignments();
    const uniqueJobs = new Set(rows.map((row) => row.job_id)).size;
    const pending = rows.filter((row) => row.status === "Pending").length;
    const progress = rows.filter((row) => row.status === "In Progress").length;
    const completed = rows.filter((row) => row.status === "Completed").length;
    const overdue = rows.filter((row) => row.status === "Overdue").length;
    const employeeCount = users().filter((item) => item.role === "employee" && Number(item.active)).length;
    const managerCount = users().filter((item) => item.role === "manager" && Number(item.active)).length;
    const cards = state.user.role === "employee"
      ? [statCard("Assigned to me", rows.length, "Jobs on your plate", "▤"), statCard("In progress", progress, "Actively moving forward", "◴"), statCard("Completed", completed, "Jobs finished", "✓"), statCard("Coming up", rows.filter((row) => row.deadline && row.deadline >= new Date().toISOString().slice(0, 10) && row.status !== "Completed").length, "Upcoming deadlines", "◷")]
      : [statCard("Total jobs", uniqueJobs, "Across your workspace", "▤"), statCard("Employees", employeeCount, "Active team members", "♙"), statCard("Managers", managerCount, "Leading your teams", "♧"), statCard("Pending jobs", pending, "Waiting to get started", "◷"), statCard("In progress", progress, "Actively moving forward", "◴"), statCard("Completed", completed, "Jobs finished", "✓"), statCard("Overdue", overdue, overdue ? "Needs your attention" : "Everything is on track", "!")];
    const filtered = rows.slice(0, 6);
    const recent = filtered.length ? `<div class="table-wrap"><table><thead><tr><th>Job</th>${state.user.role === "employee" ? "" : "<th>Employee</th>"}<th>Deadline</th><th>Priority</th><th>Status</th></tr></thead><tbody>${filtered.map((row) => `<tr><td>${jobCell(row)}</td>${state.user.role === "employee" ? "" : `<td>${esc(row.employee_name)}</td>`}<td>${dateLabel(row.deadline)}</td><td><span class="priority ${row.priority.toLowerCase()}">${esc(row.priority)}</span></td><td><span class="status ${statusClass(row.status)}">${esc(row.status)}</span></td></tr>`).join("")}</tbody></table></div>` : empty("No jobs assigned yet", "New assignments will show up here.");
    const teamTitle = state.user.role === "employee" ? "My progress" : "Team workload";
    return `<div class="page-heading"><div><h2>${state.user.role === "employee" ? `Good ${greeting()}, ${esc(state.user.name.split(" ")[0])}` : `Good ${greeting()}, ${esc(state.user.name.split(" ")[0])}`}</h2><p>Here’s what’s happening across your workspace today.</p></div>${state.user.role !== "employee" ? `<button class="button" data-action="new-job">${icon("plus")} New job</button>` : ""}</div>
      <div class="stats-grid">${cards.join("")}</div>
      <div class="dashboard-grid">
        <section class="panel"><div class="panel-head"><h3>${state.user.role === "employee" ? "My job status" : "Job overview"}</h3><span class="pill">This month</span></div><div class="panel-body"><div class="chart-wrap"><canvas id="status-chart" aria-label="Job status chart"></canvas></div><div class="legend"><span><i></i>Pending</span><span><i class="green-dot"></i>In progress</span><span><i class="amber-dot"></i>Completed</span><span><i class="pink-dot"></i>Overdue</span></div></div></section>
        <section class="panel"><div class="panel-head"><h3>Monthly activity</h3><span class="pill">Last 6 months</span></div><div class="panel-body"><div class="chart-wrap"><canvas id="month-chart" aria-label="Monthly job activity chart"></canvas></div><div class="legend"><span><i></i>Assignments</span><span><i class="green-dot"></i>Completed</span></div></div></section>
      </div>
      <section class="panel"><div class="panel-head"><h3>${teamTitle}</h3><button class="text-button" data-page="jobs">View all jobs →</button></div>${recent}</section>`;
  }

  function greeting() {
    const hour = new Date().getHours();
    return hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  }

  function jobCell(row) {
    return `<div class="job-cell"><span class="job-dot">${esc((row.title || "J").slice(0, 1).toUpperCase())}</span><span><span class="job-title">${esc(row.title)}</span><span class="job-code">${esc(row.job_code)}${row.category ? ` · ${esc(row.category)}` : ""}</span></span></div>`;
  }

  function empty(title, message) {
    return `<div class="empty-state"><strong>${title}</strong><span>${message}</span></div>`;
  }

  function visibleRows() {
    const needle = state.search.toLowerCase();
    return assignments().filter((row) => {
      const matchesSearch = !needle || [row.title, row.job_code, row.employee_name, row.employee_code].some((value) => String(value || "").toLowerCase().includes(needle));
      return matchesSearch && (state.status === "all" || row.status === state.status) && (state.priority === "all" || row.priority === state.priority) && (state.employee === "all" || String(row.employee_id) === state.employee);
    });
  }

  function jobRow(row) {
    const isEmployee = state.user.role === "employee";
    const canReview = ["admin", "manager"].includes(state.user.role);
    const statusOptions = ["Pending", "In Progress", "On Hold", "Completed", "Cancelled"];
    const mayEdit = canReview && (state.user.role === "admin" || Number(row.created_by) === Number(state.user.id));
    const statusPicker = isEmployee ? `<select class="status-select" aria-label="Update status for ${esc(row.title)}" data-assignment="${row.assignment_id}">${row.status === "Overdue" ? `<option selected disabled>Overdue</option>` : ""}${statusOptions.map((status) => `<option ${row.status === status ? "selected" : ""} value="${status}">${status}</option>`).join("")}</select><input class="progress-control" type="range" min="0" max="100" step="5" value="${row.progress}" ${["Completed", "Cancelled"].includes(row.status) ? "disabled" : ""} aria-label="Update progress for ${esc(row.title)}" data-progress-assignment="${row.assignment_id}">` : "";
    const actions = `<div class="action-row"><button class="text-button" data-action="details" data-job="${row.job_id}">Details</button>${canReview && row.status === "Completed" && !row.manager_approved ? `<button class="text-button" data-action="approve" data-assignment="${row.assignment_id}">Approve</button>` : ""}${statusPicker}${mayEdit ? `<button class="text-button" data-action="edit-job" data-job="${row.job_id}">Edit</button><button class="text-button danger-text" data-action="delete-job" data-job="${row.job_id}">Delete</button>` : ""}</div>`;
    return `<tr><td>${jobCell(row)}</td>${isEmployee ? "" : `<td><div class="member-name"><span class="avatar">${esc(initials(row.employee_name))}</span><span><strong>${esc(row.employee_name)}</strong><small>${esc(row.employee_code)}</small></span></div></td>`}<td>${dateLabel(row.deadline)}</td><td><span class="priority ${row.priority.toLowerCase()}">${esc(row.priority)}</span></td><td><div class="progress-cell"><div class="progress-label"><span>${esc(row.status)}</span><span>${row.progress}%</span></div><div class="progress-track"><span style="width:${Math.min(100, Math.max(0, row.progress))}%"></span></div></div></td><td>${actions}</td></tr>`;
  }

  function renderJobs() {
    const rows = visibleRows().filter((row) => !state.date || row.deadline === state.date);
    const isEmployee = state.user.role === "employee";
    return `<div class="page-heading"><div><h2>${isEmployee ? "My jobs" : "All jobs"}</h2><p>${isEmployee ? "Stay on top of your assignments and upcoming deadlines." : "Manage assignments, monitor progress, and keep work on track."}</p></div>${!isEmployee ? `<button class="button" data-action="new-job">${icon("plus")} Create job</button>` : ""}</div>
      <section class="panel"><div class="table-controls"><div class="toolbar"><select id="status-filter" aria-label="Filter by status"><option value="all">All statuses</option>${["Pending", "In Progress", "On Hold", "Completed", "Overdue", "Cancelled"].map((status) => `<option value="${status}" ${state.status === status ? "selected" : ""}>${status}</option>`).join("")}</select>
        <select id="priority-filter" aria-label="Filter by priority"><option value="all">All priorities</option>${["High", "Medium", "Low"].map((item) => `<option value="${item}" ${state.priority === item ? "selected" : ""}>${item} priority</option>`).join("")}</select>
        ${isEmployee ? "" : `<select id="employee-filter" aria-label="Filter by employee"><option value="all">All employees</option>${users().filter((person) => person.role === "employee" && Number(person.active)).map((person) => `<option value="${person.id}" ${state.employee === String(person.id) ? "selected" : ""}>${esc(person.name)}</option>`).join("")}</select>`}
        <input id="date-filter" type="date" aria-label="Filter due by date" value="${esc(state.date || "")}"></div>
        <span class="pill">${rows.length} assignment${rows.length === 1 ? "" : "s"}</span></div>
        ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Job</th>${isEmployee ? "" : "<th>Assigned to</th>"}<th>Deadline</th><th>Priority</th><th>Progress</th><th>Actions</th></tr></thead><tbody>${rows.map(jobRow).join("")}</tbody></table></div>` : empty("No matching jobs", assignments().length ? "Try changing your filters or search term." : "New assignments will appear here once created.")}
        <div class="table-footer">Assignments are updated in real time as team members make progress.</div></section>`;
  }

  function renderTeam() {
    const list = users().filter((item) => {
      const needle = state.search.toLowerCase();
      return (!needle || [item.name, item.user_code, item.email, item.department].some((value) => String(value || "").toLowerCase().includes(needle))) && (state.user.role === "admin" || (item.role === "employee" && Number(item.active)));
    });
    const employeeTotal = users().filter((item) => item.role === "employee" && Number(item.active)).length;
    const managerTotal = users().filter((item) => item.role === "manager" && Number(item.active)).length;
    return `<div class="page-heading"><div><h2>Your people</h2><p>Manage your team and see who's moving work forward.</p></div>${state.user.role === "admin" ? `<button class="button" data-action="new-user">${icon("plus")} Add member</button>` : ""}</div>
      <div class="report-metrics"><div class="report-metric"><span>Team members</span><strong>${employeeTotal}</strong></div><div class="report-metric"><span>Managers</span><strong>${managerTotal}</strong></div><div class="report-metric"><span>Active assignments</span><strong>${assignments().filter((item) => !["Completed", "Cancelled"].includes(item.status)).length}</strong></div></div>
      <section class="panel"><div class="table-controls"><div class="toolbar"><input id="team-search" type="search" value="${esc(state.search)}" placeholder="Search by name, ID or email…"></div><span class="pill">${list.length} people</span></div>
      ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Team member</th><th>Department</th><th>Role</th><th>Jobs</th><th>Completed</th><th>Actions</th></tr></thead><tbody>${list.map((person) => `<tr><td><div class="member-name"><span class="avatar">${esc(initials(person.name))}</span><span><strong>${esc(person.name)}</strong><small>${esc(person.user_code)} · ${esc(person.email)}</small></span></div></td><td>${esc(person.department || "—")}</td><td><span class="pill ${person.role}">${esc(person.role)}</span> ${Number(person.active) ? "" : `<span class="pill inactive">Inactive</span>`}</td><td>${Number(person.job_count || 0)}</td><td>${Number(person.completed_count || 0)}</td><td><div class="action-row">${state.user.role === "admin" && ["employee", "manager"].includes(person.role) ? `<button class="text-button" data-action="edit-user" data-user="${person.id}">Edit</button><button class="text-button ${Number(person.active) ? "danger-text" : ""}" data-action="delete-user" data-user="${person.id}" data-active="${Number(person.active) ? 0 : 1}">${Number(person.active) ? "Deactivate" : "Activate"}</button>` : `<span class="muted">—</span>`}</div></td></tr>`).join("")}</tbody></table></div>` : empty("No team members found", "Add employees or adjust your search.")}</section>`;
  }

  function reportRows() {
    const period = state.period || "month";
    const now = new Date();
    let start;
    if (period === "day") start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    else if (period === "week") {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    } else start = new Date(now.getFullYear(), now.getMonth(), 1);
    return assignments().filter((row) => {
      const assigned = row.assigned_at ? new Date(row.assigned_at.replace(" ", "T")) : null;
      return assigned && assigned >= start && assigned <= now;
    });
  }

  function renderReports() {
    const rows = reportRows();
    const done = rows.filter((row) => row.status === "Completed").length;
    const late = rows.filter((row) => row.status === "Overdue").length;
    const open = rows.filter((row) => !["Completed", "Cancelled"].includes(row.status)).length;
    const managers = users().filter((person) => person.role === "manager");
    const managerPerformance = managers.map((manager) => {
      const team = users().filter((person) => Number(person.manager_id) === Number(manager.id));
      const tasks = rows.filter((row) => team.some((person) => Number(person.id) === Number(row.employee_id)));
      const completedJobs = tasks.filter((row) => row.status === "Completed").length;
      return `<tr><td>${esc(manager.name)}</td><td>${team.length}</td><td>${tasks.length}</td><td>${completedJobs}</td><td>${tasks.length ? Math.round(completedJobs / tasks.length * 100) : 0}%</td></tr>`;
    }).join("");
    const periodName = ({ day: "today", week: "this week", month: "this month" })[state.period || "month"];
    return `<div class="page-heading"><div><h2>Reports &amp; analytics</h2><p>A clear view of your team's output, progress, and workload.</p></div></div>
      <section class="panel report-toolbar"><label for="report-period" class="muted">Reporting period</label><select id="report-period"><option value="day" ${(state.period || "month") === "day" ? "selected" : ""}>Daily</option><option value="week" ${state.period === "week" ? "selected" : ""}>Weekly</option><option value="month" ${(!state.period || state.period === "month") ? "selected" : ""}>Monthly</option></select><span style="flex:1"></span><button class="button secondary small" data-action="csv">↓ Export Excel / CSV</button><button class="button small" data-action="print">Print / save PDF</button></section>
      <div class="report-metrics" style="margin-top:16px"><div class="report-metric"><span>Assignments ${periodName}</span><strong>${rows.length}</strong></div><div class="report-metric"><span>Completed</span><strong>${done}</strong></div><div class="report-metric"><span>Overdue</span><strong>${late}</strong></div></div>
      <div class="dashboard-grid"><section class="panel"><div class="panel-head"><h3>Employee performance</h3><span class="pill">${users().filter((person) => person.role === "employee" && Number(person.active)).length} employees</span></div>
        <div class="panel-body"><div class="performance-chart chart-wrap"><canvas id="performance-chart" aria-label="Employee completion rates"></canvas></div>
        ${users().filter((person) => person.role === "employee" && Number(person.active)).length ? `<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Assigned</th><th>Completed</th><th>Completion rate</th></tr></thead><tbody>${users().filter((person) => person.role === "employee" && Number(person.active)).map((person) => { const theirs = rows.filter((row) => Number(row.employee_id) === Number(person.id)); const complete = theirs.filter((row) => row.status === "Completed").length; const rate = theirs.length ? Math.round(complete / theirs.length * 100) : 0; return `<tr><td>${esc(person.name)}</td><td>${theirs.length}</td><td>${complete}</td><td><div class="progress-cell"><div class="progress-label"><span>${rate}%</span></div><div class="progress-track"><span style="width:${rate}%"></span></div></div></td></tr>`; }).join("")}</tbody></table></div>` : empty("No performance data yet", "Assignments will be summarized here.")}</div></section>
        <section class="panel"><div class="panel-head"><h3>Workload snapshot</h3></div><div class="panel-body"><div class="chart-wrap"><canvas id="report-chart"></canvas></div><div class="legend"><span><i></i>Open (${open})</span><span><i class="green-dot"></i>Completed (${done})</span><span><i class="pink-dot"></i>Overdue (${late})</span></div></div></section></div>
      ${managers.length ? `<section class="panel" style="margin-bottom:18px"><div class="panel-head"><h3>Manager performance</h3><span class="pill">${managers.length} managers</span></div><div class="table-wrap"><table><thead><tr><th>Manager</th><th>Team size</th><th>Assignments</th><th>Completed</th><th>Completion rate</th></tr></thead><tbody>${managerPerformance}</tbody></table></div></section>` : ""}
      <section class="panel"><div class="panel-head"><h3>Job report</h3><span class="pill">${periodName}</span></div>${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Job</th><th>Employee</th><th>Assigned</th><th>Deadline</th><th>Status</th><th>Priority</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${jobCell(row)}</td><td>${esc(row.employee_name)}</td><td>${dateLabel(safeDate(row.assigned_at))}</td><td>${dateLabel(row.deadline)}</td><td><span class="status ${statusClass(row.status)}">${esc(row.status)}</span></td><td><span class="priority ${row.priority.toLowerCase()}">${esc(row.priority)}</span></td></tr>`).join("")}</tbody></table></div>` : empty("No assignments in this period", "Choose another period or create a new job.")}</section>`;
  }

  function renderProfile() {
    const user = state.user;
    return `<div class="page-heading"><div><h2>Profile &amp; settings</h2><p>Manage your account information and security settings.</p></div></div>
      <div class="profile-banner panel"><span class="avatar">${esc(initials(user.name))}</span><div><h3>${esc(user.name)}</h3><p>${esc(user.email)} · ${esc(prettyRole(user.role))} · ${esc(user.user_code)}</p></div></div>
      <div class="profile-layout"><section class="panel profile-card"><h3>Personal information</h3><p>Update your name and contact details.</p><form id="profile-form"><div class="field-grid"><div class="field"><label for="profile-name">Full name</label><input id="profile-name" name="name" required value="${esc(user.name)}"></div><div class="field"><label for="profile-email">Email address</label><input id="profile-email" name="email" type="email" required value="${esc(user.email)}"></div></div><div class="field"><label for="profile-phone">Phone number</label><input id="profile-phone" name="phone" value="${esc(user.phone || "")}" placeholder="+1 (555) 000-0000"></div><button class="button" type="submit">Save changes</button></form></section>
      <section class="panel profile-card"><h3>Change password</h3><p>Choose a strong password with at least 10 characters.</p><form id="password-form"><div class="field"><label for="current-password">Current password</label><input id="current-password" name="current_password" type="password" required autocomplete="current-password"></div><div class="field"><label for="new-password">New password</label><input id="new-password" name="new_password" type="password" required minlength="10" autocomplete="new-password"></div><button class="button secondary" type="submit">Update password</button></form></section></div>`;
  }

  function renderSettings() {
    const settings = state.data.settings || {};
    return `<div class="page-heading"><div><h2>Workspace settings</h2><p>Set your workspace name and tune deadline reminders.</p></div></div>
      <section class="panel profile-card"><h3>General</h3><p>These preferences are shared across your workspace.</p>
        <form id="settings-form"><div class="field"><label for="workspace-name">Workspace name</label><input id="workspace-name" name="workspace_name" required minlength="2" maxlength="80" value="${esc(settings.workspace_name || "Juno")}"></div>
        <div class="field"><label for="deadline-days">Deadline reminder</label><select id="deadline-days" name="deadline_alert_days">${Array.from({ length: 14 }, (_, index) => index + 1).map((days) => `<option value="${days}" ${Number(settings.deadline_alert_days || 3) === days ? "selected" : ""}>${days} day${days === 1 ? "" : "s"} before the deadline</option>`).join("")}</select><span class="muted">Employees receive a reminder for upcoming jobs and a daily notification when a job is overdue.</span></div>
        <button class="button" type="submit">Save settings</button></form></section>`;
  }

  function renderNotifications() {
    const list = state.data.notifications || [];
    return `<div class="page-heading"><div><h2>Notifications</h2><p>Updates about assignments and work in your team.</p></div><button class="button secondary small" data-action="mark-read">Mark all as read</button></div>
      <section class="panel panel-body">${list.length ? `<div class="notification-list">${list.map((item) => `<article class="notification-item"><span class="notification-dot" style="${item.read_at ? "background:#d8deea" : ""}"></span><div><strong>${esc(item.title)}</strong><p>${esc(item.message)}</p><time>${new Date(item.created_at.replace(" ", "T")).toLocaleString()}</time></div></article>`).join("")}</div>` : empty("You're all caught up", "New assignments and status updates will appear here.")}</section>`;
  }

  function renderPage() {
    if (state.page === "jobs") return renderJobs();
    if (state.page === "team") return renderTeam();
    if (state.page === "reports") return renderReports();
    if (state.page === "profile") return renderProfile();
    if (state.page === "settings") return renderSettings();
    if (state.page === "notifications") return renderNotifications();
    return renderOverview();
  }

  function drawCharts() {
    const rows = assignments();
    const statusCanvas = document.getElementById("status-chart");
    if (statusCanvas) drawDonut(statusCanvas, [rows.filter((r) => r.status === "Pending").length, rows.filter((r) => r.status === "In Progress").length, rows.filter((r) => r.status === "Completed").length, rows.filter((r) => r.status === "Overdue").length], ["#4263eb", "#23b188", "#f2b63f", "#e77ba4"]);
    const monthCanvas = document.getElementById("month-chart");
    if (monthCanvas) {
      const months = [];
      const now = new Date();
      for (let offset = 5; offset >= 0; offset--) {
        const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const count = (row) => row.assigned_at && new Date(row.assigned_at.replace(" ", "T")).getMonth() === date.getMonth() && new Date(row.assigned_at.replace(" ", "T")).getFullYear() === date.getFullYear();
        months.push({ label: date.toLocaleDateString(undefined, { month: "short" }), total: rows.filter(count).length, done: rows.filter((row) => count(row) && row.status === "Completed").length });
      }
      drawBars(monthCanvas, months);
    }
    const report = document.getElementById("report-chart");
    if (report) {
      const rowsNow = reportRows();
      drawDonut(report, [rowsNow.filter((r) => !["Completed", "Cancelled"].includes(r.status)).length, rowsNow.filter((r) => r.status === "Completed").length, rowsNow.filter((r) => r.status === "Overdue").length], ["#4263eb", "#23b188", "#e77ba4"]);
    }
    const performance = document.getElementById("performance-chart");
    if (performance) drawPerformance(performance);
  }

  function drawPerformance(canvas) {
    const { context: ctx, width, height } = canvasContext(canvas);
    const rows = reportRows();
    const employees = users().filter((person) => person.role === "employee" && Number(person.active)).slice(0, 5);
    if (!employees.length) return;
    const rowHeight = height / employees.length;
    const labelWidth = Math.min(110, width * .32);
    employees.forEach((employee, index) => {
      const items = rows.filter((row) => Number(row.employee_id) === Number(employee.id));
      const completedCount = items.filter((row) => row.status === "Completed").length;
      const rate = items.length ? Math.round(completedCount / items.length * 100) : 0;
      const y = index * rowHeight + rowHeight / 2;
      const label = employee.name.length > 16 ? `${employee.name.slice(0, 15)}…` : employee.name;
      ctx.font = "10px DM Sans"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#68748b"; ctx.fillText(label, 0, y);
      const barX = labelWidth, barWidth = Math.max(20, width - labelWidth - 42);
      ctx.fillStyle = "#edf0f6"; ctx.beginPath(); ctx.roundRect(barX, y - 5, barWidth, 10, 5); ctx.fill();
      if (rate) { ctx.fillStyle = "#4263eb"; ctx.beginPath(); ctx.roundRect(barX, y - 5, barWidth * rate / 100, 10, 5); ctx.fill(); }
      ctx.textAlign = "right"; ctx.fillStyle = "#68748b"; ctx.fillText(`${rate}%`, width, y);
    });
  }

  function canvasContext(canvas) {
    const bounds = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(bounds.width * ratio));
    canvas.height = Math.max(1, Math.round(bounds.height * ratio));
    const context = canvas.getContext("2d");
    context.scale(ratio, ratio);
    return { context, width: bounds.width, height: bounds.height };
  }

  function drawDonut(canvas, values, colors) {
    const { context: ctx, width, height } = canvasContext(canvas);
    const total = values.reduce((sum, value) => sum + value, 0);
    const radius = Math.min(width * .23, height * .38);
    const centerX = width / 2, centerY = height / 2 - 3;
    ctx.lineWidth = Math.max(13, radius * .22);
    ctx.lineCap = "round";
    if (!total) {
      ctx.beginPath(); ctx.strokeStyle = "#eef1f6"; ctx.arc(centerX, centerY, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#8993a7"; ctx.font = "12px DM Sans"; ctx.textAlign = "center"; ctx.fillText("No activity yet", centerX, centerY + 4);
      return;
    }
    let angle = -Math.PI / 2;
    values.forEach((value, index) => {
      if (!value) return;
      const next = angle + (value / total) * Math.PI * 2;
      ctx.beginPath(); ctx.strokeStyle = colors[index]; ctx.arc(centerX, centerY, radius, angle + .02, next - .02); ctx.stroke(); angle = next;
    });
    ctx.fillStyle = "#19243a"; ctx.font = "800 24px Manrope"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(total), centerX, centerY - 2);
    ctx.fillStyle = "#8993a7"; ctx.font = "10px DM Sans"; ctx.fillText("assignments", centerX, centerY + 17);
  }

  function drawBars(canvas, months) {
    const { context: ctx, width, height } = canvasContext(canvas);
    const pad = { top: 12, right: 5, bottom: 26, left: 24 };
    const chartW = width - pad.left - pad.right, chartH = height - pad.top - pad.bottom;
    const max = Math.max(4, ...months.map((month) => month.total));
    ctx.font = "9px DM Sans"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let step = 0; step <= 3; step++) {
      const y = pad.top + chartH * step / 3;
      ctx.strokeStyle = "#eef1f5"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(width - pad.right, y); ctx.stroke();
      ctx.fillStyle = "#a0a8b6"; ctx.fillText(String(Math.ceil(max * (3 - step) / 3)), pad.left - 6, y);
    }
    const slot = chartW / months.length, barWidth = Math.min(18, slot * .25);
    months.forEach((month, index) => {
      const x = pad.left + slot * index + slot / 2;
      const totalH = chartH * month.total / max, doneH = chartH * month.done / max;
      ctx.fillStyle = "#e9edff";
      if (totalH) ctx.fillRect(x - barWidth / 2, pad.top + chartH - totalH, barWidth, totalH);
      ctx.fillStyle = "#23b188";
      if (doneH) ctx.fillRect(x - barWidth / 2, pad.top + chartH - doneH, barWidth, doneH);
      ctx.fillStyle = "#929bad"; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(month.label, x, height - pad.bottom + 8);
    });
  }

  function bindEvents() {
    root.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => {
      state.page = button.dataset.page;
      if (state.page === "notifications" && state.data.unread_count) markReadQuietly();
      render();
    }));
    root.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => handleAction(button)));
    const globalSearch = document.getElementById("global-search");
    globalSearch?.addEventListener("input", (event) => {
      const cursor = event.target.selectionStart;
      state.search = event.target.value;
      if (state.page === "jobs" || state.page === "team") {
        render();
        const input = document.getElementById("global-search");
        input?.focus();
        input?.setSelectionRange(cursor, cursor);
      }
    });
    document.getElementById("status-filter")?.addEventListener("change", (event) => { state.status = event.target.value; render(); });
    document.getElementById("priority-filter")?.addEventListener("change", (event) => { state.priority = event.target.value; render(); });
    document.getElementById("employee-filter")?.addEventListener("change", (event) => { state.employee = event.target.value; render(); });
    document.getElementById("date-filter")?.addEventListener("change", (event) => { state.date = event.target.value; render(); });
    document.getElementById("team-search")?.addEventListener("input", (event) => {
      const cursor = event.target.selectionStart;
      state.search = event.target.value;
      render();
      const input = document.getElementById("team-search");
      input?.focus();
      input?.setSelectionRange(cursor, cursor);
    });
    document.getElementById("report-period")?.addEventListener("change", (event) => { state.period = event.target.value; render(); });
    root.querySelectorAll(".status-select").forEach((select) => select.addEventListener("change", async () => {
      try { await api("status", { method: "POST", body: { assignment_id: Number(select.dataset.assignment), status: select.value } }); toast("Job status updated."); await loadDashboard(); }
      catch (error) { toast(error.message, "error"); await loadDashboard(); }
    }));
    root.querySelectorAll(".progress-control").forEach((input) => input.addEventListener("change", async () => {
      const row = assignments().find((item) => Number(item.assignment_id) === Number(input.dataset.progressAssignment));
      if (!row) return;
      const nextStatus = ["Pending", "Overdue"].includes(row.status) ? "In Progress" : row.status;
      try { await api("status", { method: "POST", body: { assignment_id: Number(input.dataset.progressAssignment), status: nextStatus, progress: Number(input.value) } }); toast("Progress updated."); await loadDashboard(); }
      catch (error) { toast(error.message, "error"); await loadDashboard(); }
    }));
    document.getElementById("profile-form")?.addEventListener("submit", submitProfile);
    document.getElementById("password-form")?.addEventListener("submit", submitPassword);
    document.getElementById("settings-form")?.addEventListener("submit", submitSettings);
  }

  async function handleAction(button) {
    const action = button.dataset.action;
    if (action === "menu") { document.getElementById("sidebar")?.classList.toggle("open"); return; }
    if (action === "logout") {
      try { await api("logout", { method: "POST", body: {} }); state.user = null; state.data = null; state.page = "overview"; showLogin(); }
      catch (error) { toast(error.message, "error"); }
      return;
    }
    if (action === "new-job") { openJobModal(); return; }
    if (action === "new-user") { openUserModal(); return; }
    if (action === "edit-user") { openUserModal(users().find((person) => Number(person.id) === Number(button.dataset.user))); return; }
    if (action === "delete-user") {
      const activating = button.dataset.active === "1";
      if (!activating && !window.confirm("Deactivate this account? The user will no longer be able to sign in.")) return;
      try { await api("delete_user", { method: "POST", body: { id: Number(button.dataset.user), active: activating ? 1 : 0 } }); toast(activating ? "Account activated." : "Account deactivated."); await loadDashboard(); }
      catch (error) { toast(error.message, "error"); }
      return;
    }
    if (action === "edit-job") { openJobModal(assignments().find((row) => Number(row.job_id) === Number(button.dataset.job))); return; }
    if (action === "delete-job") {
      if (!window.confirm("Delete this job and its assignment history? This cannot be undone.")) return;
      try { await api("delete_job", { method: "POST", body: { id: Number(button.dataset.job) } }); toast("Job deleted."); await loadDashboard(); }
      catch (error) { toast(error.message, "error"); }
      return;
    }
    if (action === "details") { openDetails(Number(button.dataset.job)); return; }
    if (action === "approve") {
      try { await api("approve", { method: "POST", body: { assignment_id: Number(button.dataset.assignment) } }); toast("Completion approved."); await loadDashboard(); }
      catch (error) { toast(error.message, "error"); }
      return;
    }
    if (action === "mark-read") { await markReadQuietly(); return; }
    if (action === "csv") { downloadCsv(); return; }
    if (action === "print") { window.print(); }
  }

  function modal(title, content, onClose = true) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h3>${esc(title)}</h3><button class="close-button" aria-label="Close dialog">×</button></div><div class="modal-body">${content}</div><div class="modal-foot" id="modal-foot"></div></section>`;
    document.body.append(backdrop);
    const onEscape = (event) => {
      if (event.key === "Escape") close();
    };
    const close = () => {
      backdrop.remove();
      document.removeEventListener("keydown", onEscape);
    };
    if (onClose) {
      backdrop.querySelector(".close-button").addEventListener("click", close);
      backdrop.addEventListener("click", (event) => { if (event.target === backdrop) close(); });
      document.addEventListener("keydown", onEscape);
    }
    return { backdrop, close, foot: backdrop.querySelector("#modal-foot"), body: backdrop.querySelector(".modal-body") };
  }

  function openJobModal(existing) {
    const edit = Boolean(existing);
    const employees = users().filter((person) => person.role === "employee" && Number(person.active));
    const categories = state.data.categories || [];
    const dialog = modal(edit ? "Edit job" : "Create a new job", `<form id="job-form">
      <div class="field"><label for="job-title">Job title</label><input id="job-title" name="title" required maxlength="180" value="${edit ? esc(existing.title) : ""}" placeholder="e.g. Prepare Q3 product launch"></div>
      <div class="field"><label for="job-description">Description</label><textarea id="job-description" name="description" placeholder="Add context, deliverables, and helpful details…">${edit ? esc(existing.description) : ""}</textarea></div>
      <div class="field-grid"><div class="field"><label for="job-category">Category</label><select id="job-category" name="category_id"><option value="">Choose a category</option>${categories.map((category) => `<option value="${category.id}" ${edit && category.name === existing.category ? "selected" : ""}>${esc(category.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="job-priority">Priority</label><select id="job-priority" name="priority">${["Low", "Medium", "High"].map((item) => `<option ${(edit ? existing.priority === item : item === "Medium") ? "selected" : ""}>${item}</option>`).join("")}</select></div></div>
      <div class="field-grid"><div class="field"><label for="job-start">Start date</label><input id="job-start" type="date" name="start_date" value="${edit ? safeDate(existing.start_date) : new Date().toISOString().slice(0, 10)}"></div><div class="field"><label for="job-deadline">Deadline</label><input id="job-deadline" type="date" name="deadline" value="${edit ? safeDate(existing.deadline) : ""}"></div></div>
      ${edit ? "" : `<div class="field"><label>Assign to employees</label>${employees.length ? `<div class="check-grid">${employees.map((person) => `<label class="check-option"><input type="checkbox" name="employee_ids" value="${person.id}">${esc(person.name)} <span class="muted">· ${esc(person.department || person.user_code)}</span></label>`).join("")}</div>` : `<div class="notice">Add an employee before creating an assignment.</div>`}</div>`}
      <div id="job-form-error"></div></form>`);
    dialog.foot.innerHTML = `<button class="button secondary" type="button" data-close>Cancel</button><button class="button" type="submit" form="job-form">${edit ? "Save changes" : "Create job"}</button>`;
    dialog.foot.querySelector("[data-close]").addEventListener("click", dialog.close);
    dialog.body.querySelector("#job-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const body = Object.fromEntries(formData);
      if (!edit) body.employee_ids = formData.getAll("employee_ids").map(Number);
      if (edit) body.id = Number(existing.job_id);
      const button = dialog.foot.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api(edit ? "update_job" : "create_job", { method: "POST", body });
        dialog.close(); toast(edit ? "Job updated." : "Job created and assigned."); await loadDashboard();
      } catch (error) { dialog.body.querySelector("#job-form-error").innerHTML = `<div class="form-error">${esc(error.message)}</div>`; button.disabled = false; }
    });
  }

  function openUserModal(person) {
    const edit = Boolean(person);
    const managers = users().filter((item) => item.role === "manager" && Number(item.active));
    const dialog = modal(edit ? "Edit team member" : "Add a team member", `<form id="user-form">
      <div class="field-grid"><div class="field"><label for="user-name">Full name</label><input id="user-name" name="name" required value="${edit ? esc(person.name) : ""}"></div><div class="field"><label for="user-email">Work email</label><input id="user-email" name="email" type="email" required value="${edit ? esc(person.email) : ""}"></div></div>
      <div class="field-grid"><div class="field"><label for="user-phone">Phone</label><input id="user-phone" name="phone" value="${edit ? esc(person.phone || "") : ""}"></div><div class="field"><label for="user-role">Role</label><select id="user-role" name="role" ${edit ? "disabled" : ""}><option value="employee" ${edit && person.role === "employee" ? "selected" : ""}>Employee</option><option value="manager" ${edit && person.role === "manager" ? "selected" : ""}>Manager</option></select></div></div>
      <div class="field"><label for="user-department">Department</label><input id="user-department" name="department" value="${edit ? esc(person.department || "") : ""}" placeholder="e.g. Product"></div>
      <div class="field" id="designation-field"><label for="user-designation">Designation</label><input id="user-designation" name="designation" value="${edit ? esc(person.designation || "") : ""}" placeholder="e.g. Product designer"></div>
      <div class="field" id="manager-field"><label for="user-manager">Manager</label><select id="user-manager" name="manager_id"><option value="">Not assigned</option>${managers.map((manager) => `<option value="${manager.id}" ${edit && Number(person.manager_id) === Number(manager.id) ? "selected" : ""}>${esc(manager.name)}</option>`).join("")}</select></div>
      ${edit ? "" : `<div class="field"><label for="user-password">Temporary password (10+ characters)</label><input id="user-password" name="password" type="password" required minlength="10" autocomplete="new-password"></div>`}
      <div id="user-form-error"></div></form>`);
    const roleSelect = dialog.body.querySelector("#user-role");
    const updateRoleFields = () => {
      const employee = roleSelect.value === "employee";
      dialog.body.querySelector("#designation-field").classList.toggle("hidden", !employee);
      dialog.body.querySelector("#manager-field").classList.toggle("hidden", !employee);
    };
    updateRoleFields();
    roleSelect.addEventListener("change", updateRoleFields);
    dialog.foot.innerHTML = `<button class="button secondary" type="button" data-close>Cancel</button><button class="button" type="submit" form="user-form">${edit ? "Save changes" : "Create account"}</button>`;
    dialog.foot.querySelector("[data-close]").addEventListener("click", dialog.close);
    dialog.body.querySelector("#user-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.currentTarget));
      if (edit) { body.id = Number(person.id); body.role = person.role; }
      const button = dialog.foot.querySelector('button[type="submit"]');
      button.disabled = true;
      try { await api("save_user", { method: "POST", body }); dialog.close(); toast(edit ? "Team member updated." : "Team member added."); await loadDashboard(); }
      catch (error) { dialog.body.querySelector("#user-form-error").innerHTML = `<div class="form-error">${esc(error.message)}</div>`; button.disabled = false; }
    });
  }

  async function openDetails(jobId) {
    const job = assignments().find((row) => Number(row.job_id) === Number(jobId));
    if (!job) return;
    const dialog = modal(job.title, `<div class="job-cell" style="margin-bottom:15px">${jobCell(job)}</div><p class="muted" style="line-height:1.6">${esc(job.description || "No description provided.")}</p>
      <div class="field-grid"><div><span class="muted">Status</span><p><span class="status ${statusClass(job.status)}">${esc(job.status)}</span></p></div><div><span class="muted">Deadline</span><p>${dateLabel(job.deadline)}</p></div></div>
      <div class="field"><label for="job-comment">Comments &amp; feedback</label><textarea id="job-comment" placeholder="Share an update or leave feedback…"></textarea></div>
      <div id="comments-list" class="notification-list"><span class="muted">Loading comments…</span></div>
      <h4 class="history-heading">Assignment history</h4><div id="history-list" class="notification-list"><span class="muted">Loading history…</span></div>
      <div id="documents-list" class="notification-list" style="margin-top:12px"><span class="muted">Loading documents…</span></div>
      <div class="field" style="margin-top:18px"><label for="job-document">Attach a document (PDF, JPG, PNG, TXT, DOCX, XLSX · 8 MB max)</label><input id="job-document" type="file" accept=".pdf,.jpg,.jpeg,.png,.txt,.docx,.xlsx"></div>`);
    dialog.foot.innerHTML = `<button class="button secondary" type="button" data-close>Close</button><button class="button secondary" type="button" data-upload>Upload document</button><button class="button" type="button" data-comment>Post comment</button>`;
    dialog.foot.querySelector("[data-close]").addEventListener("click", dialog.close);
    dialog.foot.querySelector("[data-comment]").addEventListener("click", async () => {
      const input = dialog.body.querySelector("#job-comment");
      if (!input.value.trim()) return toast("Write a comment first.", "error");
      try { await api("comment", { method: "POST", body: { job_id: jobId, comment: input.value } }); input.value = ""; await loadComments(); toast("Comment added."); }
      catch (error) { toast(error.message, "error"); }
    });
    dialog.foot.querySelector("[data-upload]").addEventListener("click", async () => {
      const input = dialog.body.querySelector("#job-document");
      if (!input.files[0]) return toast("Choose a document first.", "error");
      const form = new FormData();
      form.append("job_id", String(jobId));
      form.append("document", input.files[0]);
      try { await api("upload", { method: "POST", form }); input.value = ""; toast("Document uploaded."); await loadDocuments(); }
      catch (error) { toast(error.message, "error"); }
    });
    async function loadComments() {
      try {
          const result = await api("comments", { query: { job_id: jobId } });
        const host = dialog.body.querySelector("#comments-list");
        host.innerHTML = result.comments.length ? result.comments.map((comment) => `<article class="notification-item"><span class="avatar">${esc(initials(comment.name))}</span><div><strong>${esc(comment.name)}</strong><p>${esc(comment.comment)}</p><time>${new Date(comment.created_at.replace(" ", "T")).toLocaleString()}</time></div></article>`).join("") : `<span class="muted">No comments yet. Start the conversation.</span>`;
      } catch (error) { dialog.body.querySelector("#comments-list").textContent = error.message; }
    }
    async function loadDocuments() {
      try {
        const result = await api("documents", { query: { job_id: jobId } });
        const host = dialog.body.querySelector("#documents-list");
        host.innerHTML = result.documents.length ? result.documents.map((document) => `<article class="activity-row"><span class="job-dot">↧</span><div class="activity-copy"><strong>${esc(document.original_name)}</strong><span>${Math.ceil(Number(document.file_size) / 1024)} KB · ${dateLabel(safeDate(document.created_at))}</span></div><a class="text-button" href="api.php?action=download&amp;id=${Number(document.id)}">Download</a></article>`).join("") : `<span class="muted">No documents attached yet.</span>`;
      } catch (error) { dialog.body.querySelector("#documents-list").textContent = error.message; }
    }
    async function loadHistory() {
      try {
        const result = await api("history", { query: { job_id: jobId } });
        const host = dialog.body.querySelector("#history-list");
        host.innerHTML = result.history.length ? result.history.map((item) => `<article class="activity-row"><span class="job-dot">${esc((item.new_status || "?").slice(0, 1))}</span><div class="activity-copy"><strong>${esc(item.old_status || "Created")} → ${esc(item.new_status)}</strong><span>${esc(item.note || "")}</span></div><span class="activity-date">${esc(item.name)} · ${new Date(item.created_at.replace(" ", "T")).toLocaleDateString()}</span></article>`).join("") : `<span class="muted">No status updates yet.</span>`;
      } catch (error) { dialog.body.querySelector("#history-list").textContent = error.message; }
    }
    await Promise.all([loadComments(), loadDocuments(), loadHistory()]);
  }

  async function submitProfile(event) {
    event.preventDefault();
    try { const result = await api("profile", { method: "POST", body: Object.fromEntries(new FormData(event.currentTarget)) }); state.user = result.user; toast("Profile updated."); render(); }
    catch (error) { toast(error.message, "error"); }
  }

  async function submitPassword(event) {
    event.preventDefault();
    try { await api("password", { method: "POST", body: Object.fromEntries(new FormData(event.currentTarget)) }); event.currentTarget.reset(); toast("Password changed."); }
    catch (error) { toast(error.message, "error"); }
  }

  async function markReadQuietly() {
    try { await api("mark_notifications", { method: "POST", body: {} }); state.data = await api("dashboard"); render(); }
    catch (error) { toast(error.message, "error"); }
  }

  function downloadCsv() {
    const rows = reportRows();
    const columns = ["Job ID", "Job title", "Employee", "Employee ID", "Status", "Priority", "Assigned date", "Deadline", "Progress"];
    const quote = (value) => {
      let safe = String(value ?? "");
      if (/^[\s]*[=+\-@]/.test(safe)) safe = `'${safe}`;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const content = [columns, ...rows.map((row) => [row.job_code, row.title, row.employee_name, row.employee_code, row.status, row.priority, safeDate(row.assigned_at), row.deadline, `${row.progress}%`])]
      .map((row) => row.map(quote).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff", content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `juno-job-report-${state.period || "month"}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function start() {
    try {
      const result = await api("session");
      if (result.setup_required) return showLogin(true);
      if (!result.user) return showLogin();
      state.user = result.user;
      await loadDashboard();
    } catch (error) {
      root.innerHTML = `<div class="login-wrap"><section class="login-panel"><span class="brand-mark">!</span><h2 style="margin-top:24px">Could not connect</h2><p>${esc(error.message)} Make sure MySQL is running, <code>schema.sql</code> has been imported, and the database settings are correct.</p><button class="button secondary" onclick="location.reload()">Try again</button></section></div>`;
    }
  }

  start();
})();

const state = {
    user: null,
    activeView: null,
    stats: null,
    books: [],
    categories: [],
    students: [],
    requests: [],
    loans: [],
    fines: [],
    myLoans: [],
    myRequests: [],
    myFines: [],
    filters: {
        adminBookSearch: "",
        adminBookCategory: "all",
        adminBookAvail: "all",
        adminCategorySearch: "",
        adminReqStatus: "all",
        adminReqSearch: "",
        adminLoanStatus: "all",
        adminLoanSearch: "",
        adminFineStatus: "all",
        adminFineSearch: "",
        adminStudentSearch: "",
        studentBookSearch: "",
        studentBookCategory: "all",
        studentBookAvail: "all",
        studentLoanStatus: "all",
    },
    catalogLayout: "grid",
    confirmCallback: null,
};

const VIEW_META = {
    "admin-overview": {
        title: "Library Overview",
        subtitle: "Collection inventory, pending requests, and circulation metrics",
        actionLabel: "+ Issue Book",
        actionHandler: () => openIssueModal(),
    },
    "admin-books": {
        title: "Book Catalog",
        subtitle: "Manage titles, ISBN metadata, shelf locations, and copy counts",
        actionLabel: "+ Add Book",
        actionHandler: () => openBookModal(),
    },
    "admin-categories": {
        title: "Book Categories",
        subtitle: "Organize catalog titles into managed subject categories",
        actionLabel: "+ Add Category",
        actionHandler: () => openCategoryModal(),
    },
    "admin-requests": {
        title: "Book Requests",
        subtitle: "Review, approve, or decline student borrow requests",
        actionLabel: "+ Issue Book",
        actionHandler: () => openIssueModal(),
    },
    "admin-loans": {
        title: "Circulation & Loans",
        subtitle: "Track active checkouts, due dates, overdue items, and returns",
        actionLabel: "+ Issue Book",
        actionHandler: () => openIssueModal(),
    },
    "admin-fines": {
        title: "Fines & Dues",
        subtitle: "Track overdue fines ($2.00/day) and mark payments or waivers",
        actionLabel: null,
        actionHandler: null,
    },
    "admin-students": {
        title: "Library Members",
        subtitle: "Registered students and their active borrowing activity",
        actionLabel: "+ Register Student",
        actionHandler: () => openStudentModal(),
    },
    "student-overview": {
        title: "My Library",
        subtitle: "Your active loans, due dates, and catalog highlights",
        actionLabel: "Browse Catalog",
        actionHandler: () => switchView("student-catalog"),
    },
    "student-catalog": {
        title: "Browse Catalog",
        subtitle: "Search available books and submit borrow requests",
        actionLabel: null,
        actionHandler: null,
    },
    "student-loans": {
        title: "My Loans & History",
        subtitle: "Active borrowed books, due dates, and past returns",
        actionLabel: "Browse Catalog",
        actionHandler: () => switchView("student-catalog"),
    },
    "student-requests": {
        title: "My Requests",
        subtitle: "Follow approval progress or cancel pending borrow requests",
        actionLabel: "Browse Catalog",
        actionHandler: () => switchView("student-catalog"),
    },
    "student-fines": {
        title: "My Fines",
        subtitle: "View overdue fine balances and settlement history",
        actionLabel: "My Loans",
        actionHandler: () => switchView("student-loans"),
    },
};

function formatCurrency(amount) {
    return `$${Number(amount || 0).toFixed(2)}`;
}

function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatDate(isoStr) {
    if (!isoStr) return "—";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return String(isoStr);
    return dt.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateX(16px)";
        toast.style.transition = "all 0.2s ease";
        setTimeout(() => toast.remove(), 220);
    }, 3400);
}

async function api(url, options = {}) {
    const config = {
        headers: { "Content-Type": "application/json", ...(options.headers || {}) },
        ...options,
    };
    const res = await fetch(url, config);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401) {
            handleSessionExpired();
        }
        throw new Error(data.status || `Request failed (${res.status})`);
    }
    return data;
}

function handleSessionExpired() {
    state.user = null;
    document.getElementById("appShell").classList.add("hidden");
    document.getElementById("authView").classList.remove("hidden");
}

function openModal(modalId) {
    const backdrop = document.getElementById("modalBackdrop");
    document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
    document.getElementById(modalId).classList.remove("hidden");
    backdrop.classList.remove("hidden");
}

function closeModals() {
    document.getElementById("modalBackdrop").classList.add("hidden");
    document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
    state.confirmCallback = null;
}

function openConfirm({ title, message, confirmLabel = "Confirm", danger = true, onConfirm }) {
    document.getElementById("confirmTitle").textContent = title;
    document.getElementById("confirmMessage").textContent = message;
    const btn = document.getElementById("confirmProceedBtn");
    btn.textContent = confirmLabel;
    btn.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
    state.confirmCallback = onConfirm;
    openModal("confirmModal");
}

document.addEventListener("DOMContentLoaded", () => {
    bindAuthEvents();
    bindShellEvents();
    bindAdminEvents();
    bindStudentEvents();
    checkSession();
});

async function checkSession() {
    try {
        const res = await fetch("/me");
        const data = await res.json();
        if (data.authenticated && data.user) {
            enterApp(data.user);
        }
    } catch (err) {
        showToast("Unable to connect to server", "error");
    }
}

function bindAuthEvents() {
    document.querySelectorAll(".auth-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.authTab;
            document.querySelectorAll(".auth-tab").forEach((t) => {
                const active = t.dataset.authTab === target;
                t.classList.toggle("active", active);
                t.setAttribute("aria-selected", String(active));
            });
            document.getElementById("loginForm").classList.toggle("hidden", target !== "login");
            document.getElementById("signupForm").classList.toggle("hidden", target !== "signup");
        });
    });

    document.getElementById("loginForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = document.getElementById("loginEmail").value.trim();
        const password = document.getElementById("loginPassword").value;
        const expectedRole = document.getElementById("loginRoleFilter").value;
        if (!email || !password) {
            showToast("Please enter both email and password", "warning");
            return;
        }
        try {
            const data = await api("/login", {
                method: "POST",
                body: JSON.stringify({ email, password, expected_role: expectedRole }),
            });
            showToast(data.status, "success");
            enterApp(data.user);
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    document.getElementById("signupForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const full_name = document.getElementById("signupFullName").value.trim();
        const email = document.getElementById("signupEmail").value.trim();
        const password = document.getElementById("signupPassword").value;
        const role = document.getElementById("signupRole").value;

        try {
            const data = await api("/signup", {
                method: "POST",
                body: JSON.stringify({ full_name, email, password, role }),
            });
            showToast(data.status, "success");
            document.getElementById("signupForm").reset();
            enterApp(data.user);
        } catch (err) {
            showToast(err.message, "error");
        }
    });
}

function bindShellEvents() {
    document.getElementById("logoutBtn").addEventListener("click", async () => {
        try {
            await api("/logout", { method: "POST" });
            state.user = null;
            document.getElementById("appShell").classList.add("hidden");
            document.getElementById("authView").classList.remove("hidden");
            document.getElementById("loginForm").reset();
            showToast("Signed out successfully", "info");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
        btn.addEventListener("click", () => {
            switchView(btn.dataset.view);
            closeMobileSidebar();
        });
    });

    document.querySelectorAll("[data-goto]").forEach((btn) => {
        btn.addEventListener("click", () => switchView(btn.dataset.goto));
    });

    document.getElementById("menuToggleBtn").addEventListener("click", () => {
        document.getElementById("sidebar").classList.add("open");
        document.getElementById("sidebarBackdrop").classList.remove("hidden");
    });

    document.getElementById("closeSidebarBtn").addEventListener("click", closeMobileSidebar);
    document.getElementById("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

    document.querySelectorAll(".modal-close").forEach((btn) => {
        btn.addEventListener("click", closeModals);
    });
    document.getElementById("modalBackdrop").addEventListener("click", (e) => {
        if (e.target.id === "modalBackdrop") closeModals();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !document.getElementById("modalBackdrop").classList.contains("hidden")) {
            closeModals();
        }
    });

    document.getElementById("confirmProceedBtn").addEventListener("click", async () => {
        const fn = state.confirmCallback;
        closeModals();
        if (typeof fn === "function") await fn();
    });

    document.getElementById("globalSearchInput").addEventListener("input", (e) => {
        const val = e.target.value;
        if (!state.user) return;
        if (state.user.role === "admin") {
            state.filters.adminBookSearch = val;
            document.getElementById("adminBookSearch").value = val;
            if (state.activeView !== "admin-books" && val.trim()) {
                switchView("admin-books");
            } else {
                renderAdminBooks();
            }
        } else {
            state.filters.studentBookSearch = val;
            document.getElementById("studentBookSearch").value = val;
            if (state.activeView !== "student-catalog" && val.trim()) {
                switchView("student-catalog");
            } else {
                renderStudentCatalog();
            }
        }
    });
}

function closeMobileSidebar() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.add("hidden");
}

async function enterApp(user) {
    state.user = user;
    document.getElementById("authView").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");

    const displayName = user.full_name || user.username;
    document.getElementById("userDisplayName").textContent = displayName;
    document.getElementById("userDisplayRole").textContent = user.role === "admin" ? "Librarian / Admin" : "Student Member";
    document.getElementById("userAvatar").textContent = displayName.charAt(0).toUpperCase();
    document.getElementById("sidebarRoleLabel").textContent = user.role === "admin" ? "Librarian Portal" : "Student Portal";

    const isAdmin = user.role === "admin";
    document.getElementById("adminNavGroup").classList.toggle("hidden", !isAdmin);
    document.getElementById("studentNavGroup").classList.toggle("hidden", isAdmin);

    switchView(isAdmin ? "admin-overview" : "student-overview");
    await refreshAllData();
}

function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".view-panel").forEach((v) => v.classList.add("hidden"));
    const target = document.getElementById(`view-${viewId}`);
    if (target) target.classList.remove("hidden");

    document.querySelectorAll(".nav-item[data-view]").forEach((item) => {
        item.classList.toggle("active", item.dataset.view === viewId);
    });

    const meta = VIEW_META[viewId] || { title: "Dashboard", subtitle: "" };
    document.getElementById("pageTitle").textContent = meta.title;
    document.getElementById("pageSubtitle").textContent = meta.subtitle;

    const topBtn = document.getElementById("topbarPrimaryBtn");
    if (meta.actionLabel) {
        topBtn.textContent = meta.actionLabel;
        topBtn.classList.remove("hidden");
        topBtn.onclick = meta.actionHandler;
    } else {
        topBtn.classList.add("hidden");
        topBtn.onclick = null;
    }
}

async function refreshAllData() {
    if (!state.user) return;
    try {
        if (state.user.role === "admin") {
            const [stats, books, categories, requests, loans, fines, students] = await Promise.all([
                api("/dashboard/stats"),
                api("/books"),
                api("/categories"),
                api("/bookRequests"),
                api("/issueReport"),
                api("/fines"),
                api("/students"),
            ]);
            state.stats = stats;
            state.books = books;
            state.categories = categories;
            state.requests = requests;
            state.loans = loans;
            state.fines = fines;
            state.students = students;

            populateCategoryDropdowns();
            updateAdminNavBadges();
            renderAdminOverview();
            renderAdminBooks();
            renderAdminCategories();
            renderAdminRequests();
            renderAdminLoans();
            renderAdminFines();
            renderAdminStudents();
        } else {
            const [stats, books, categories, myLoans, myRequests, myFines] = await Promise.all([
                api("/dashboard/stats"),
                api("/books"),
                api("/categories"),
                api("/student/issued"),
                api("/student/requests"),
                api("/student/fines"),
            ]);
            state.stats = stats;
            state.books = books;
            state.categories = categories;
            state.myLoans = myLoans;
            state.myRequests = myRequests;
            state.myFines = myFines;

            populateCategoryDropdowns();
            updateStudentNavBadges();
            renderStudentOverview();
            renderStudentCatalog();
            renderStudentLoans();
            renderStudentRequests();
            renderStudentFines();
        }
    } catch (err) {
        showToast(err.message, "error");
    }
}

function populateCategoryDropdowns() {
    const categoryNames = state.categories.length > 0
        ? state.categories.map((c) => c.name)
        : Array.from(new Set(state.books.map((b) => (b.category || "General").trim() || "General"))).sort();

    ["adminBookCategory", "studentBookCategory"].forEach((id) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value;
        select.innerHTML = `<option value="all">All Categories</option>` +
            categoryNames.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
        if (categoryNames.includes(current)) select.value = current;
    });

    const bookCatSelect = document.getElementById("bookCategorySelect");
    if (bookCatSelect) {
        bookCatSelect.innerHTML = state.categories.map((c) =>
            `<option value="${c.id}">${escapeHtml(c.name)}</option>`
        ).join("");
    }
}

function bindAdminEvents() {
    document.getElementById("openAddBookBtn").addEventListener("click", () => openBookModal());
    document.getElementById("openAddCategoryBtn").addEventListener("click", () => openCategoryModal());
    document.getElementById("openAddStudentBtn").addEventListener("click", () => openStudentModal());
    document.getElementById("openIssueModalBtn").addEventListener("click", () => openIssueModal());

    document.getElementById("adminCategorySearch").addEventListener("input", (e) => {
        state.filters.adminCategorySearch = e.target.value;
        renderAdminCategories();
    });

    document.querySelectorAll("#adminFineFilterPills .pill").forEach((pill) => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#adminFineFilterPills .pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            state.filters.adminFineStatus = pill.dataset.fineFilter;
            renderAdminFines();
        });
    });
    document.getElementById("adminFineSearch").addEventListener("input", (e) => {
        state.filters.adminFineSearch = e.target.value;
        renderAdminFines();
    });

    document.getElementById("adminBookSearch").addEventListener("input", (e) => {
        state.filters.adminBookSearch = e.target.value;
        renderAdminBooks();
    });
    document.getElementById("adminBookCategory").addEventListener("change", (e) => {
        state.filters.adminBookCategory = e.target.value;
        renderAdminBooks();
    });
    document.getElementById("adminBookAvail").addEventListener("change", (e) => {
        state.filters.adminBookAvail = e.target.value;
        renderAdminBooks();
    });

    document.querySelectorAll("#adminRequestFilterPills .pill").forEach((pill) => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#adminRequestFilterPills .pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            state.filters.adminReqStatus = pill.dataset.reqFilter;
            renderAdminRequests();
        });
    });
    document.getElementById("adminReqSearch").addEventListener("input", (e) => {
        state.filters.adminReqSearch = e.target.value;
        renderAdminRequests();
    });

    document.querySelectorAll("#adminLoanFilterPills .pill").forEach((pill) => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#adminLoanFilterPills .pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            state.filters.adminLoanStatus = pill.dataset.loanFilter;
            renderAdminLoans();
        });
    });
    document.getElementById("adminLoanSearch").addEventListener("input", (e) => {
        state.filters.adminLoanSearch = e.target.value;
        renderAdminLoans();
    });

    document.getElementById("adminStudentSearch").addEventListener("input", (e) => {
        state.filters.adminStudentSearch = e.target.value;
        renderAdminStudents();
    });

    document.getElementById("bookForm").addEventListener("submit", handleSaveBook);
    document.getElementById("categoryForm").addEventListener("submit", handleSaveCategory);
    document.getElementById("studentForm").addEventListener("submit", handleAddStudent);
    document.getElementById("issueForm").addEventListener("submit", handleAdminIssue);
}

function updateAdminNavBadges() {
    const pendingBadge = document.getElementById("navPendingBadge");
    const overdueBadge = document.getElementById("navOverdueBadge");
    const finesBadge = document.getElementById("navUnpaidFinesBadge");
    const pending = state.stats?.pending_requests || 0;
    const overdue = state.stats?.overdue_loans || 0;
    const unpaidFines = state.stats?.unpaid_fines_count || 0;

    pendingBadge.textContent = pending;
    pendingBadge.classList.toggle("hidden", pending === 0);

    overdueBadge.textContent = overdue;
    overdueBadge.classList.toggle("hidden", overdue === 0);

    finesBadge.textContent = unpaidFines;
    finesBadge.classList.toggle("hidden", unpaidFines === 0);
}

function renderAdminOverview() {
    const s = state.stats || {};
    document.getElementById("adminKpiGrid").innerHTML = `
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Catalog Titles</span>
                <div class="kpi-icon"><span class="icon icon-sm" style="--icon: url('/icons/book.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.total_titles ?? 0}</div>
            <div class="kpi-foot">${s.total_copies ?? 0} total physical copies</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Available on Shelf</span>
                <div class="kpi-icon success"><span class="icon icon-sm" style="--icon: url('/icons/check.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.available_copies ?? 0}</div>
            <div class="kpi-foot">${s.checked_out_copies ?? 0} currently checked out</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Active Loans</span>
                <div class="kpi-icon ${s.overdue_loans > 0 ? "danger" : "amber"}"><span class="icon icon-sm" style="--icon: url('/icons/clock.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.active_loans ?? 0}</div>
            <div class="kpi-foot">${s.overdue_loans > 0 ? `${s.overdue_loans} overdue return(s)` : "No overdue books"}</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Pending Requests</span>
                <div class="kpi-icon amber"><span class="icon icon-sm" style="--icon: url('/icons/message.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.pending_requests ?? 0}</div>
            <div class="kpi-foot">${s.unpaid_fines_count > 0 ? `${formatCurrency(s.unpaid_fines_total)} unpaid fines` : `${s.total_students ?? 0} registered students`}</div>
        </div>
    `;

    const pendingListEl = document.getElementById("overviewPendingList");
    const pendingReqs = state.requests.filter((r) => r.status === "pending").slice(0, 5);
    if (pendingReqs.length === 0) {
        pendingListEl.innerHTML = `<div class="empty-state"><strong>All caught up</strong>No pending book requests right now.</div>`;
    } else {
        pendingListEl.innerHTML = pendingReqs.map((r) => `
            <div class="stack-item">
                <div class="stack-item-info">
                    <strong>${escapeHtml(r.book)}</strong>
                    <span>Requested by ${escapeHtml(r.student_name || r.student_email)} · ${formatDate(r.request_date)}</span>
                </div>
                <div class="row-actions">
                    <button type="button" class="btn btn-soft-success btn-sm" data-approve-req="${r.id}" ${r.available <= 0 ? "disabled title='Out of stock'" : ""}>Approve</button>
                    <button type="button" class="btn btn-soft-danger btn-sm" data-reject-req="${r.id}">Reject</button>
                </div>
            </div>
        `).join("");
        bindRequestActionButtons(pendingListEl);
    }

    const catEl = document.getElementById("overviewCategories");
    const cats = s.categories || [];
    const maxCopies = Math.max(1, ...cats.map((c) => c.copies));
    if (cats.length === 0) {
        catEl.innerHTML = `<div class="empty-state"><strong>No books yet</strong>Add books to see collection distribution.</div>`;
    } else {
        catEl.innerHTML = cats.slice(0, 6).map((c) => {
            const pct = Math.round((c.copies / maxCopies) * 100);
            return `
                <div>
                    <div class="cat-row-head">
                        <strong>${escapeHtml(c.category)} (${c.titles})</strong>
                        <span>${c.available} / ${c.copies} avail</span>
                    </div>
                    <div class="meter-track"><div class="meter-fill" style="width:${pct}%"></div></div>
                </div>
            `;
        }).join("");
    }

    const loansTbody = document.getElementById("overviewLoansTbody");
    const activeLoans = state.loans.filter((l) => l.status === "issued").slice(0, 6);
    if (activeLoans.length === 0) {
        loansTbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><strong>No active loans</strong>All library copies are currently checked in.</div></td></tr>`;
    } else {
        loansTbody.innerHTML = activeLoans.map((l) => `
            <tr>
                <td><span class="cell-title">${escapeHtml(l.student_name || l.student_email)}</span><span class="cell-sub">${escapeHtml(l.student_email || "")}</span></td>
                <td><span class="cell-title">${escapeHtml(l.book)}</span><span class="cell-sub">${escapeHtml(l.author)}</span></td>
                <td>${formatDate(l.issue_date)}</td>
                <td>${formatDate(l.due_date)}</td>
                <td>${l.is_overdue ? `<span class="badge badge-danger">${l.days_overdue}d Overdue</span>` : `<span class="badge badge-primary">Issued</span>`}</td>
                <td class="text-right"><button type="button" class="btn btn-secondary btn-sm" data-return-loan="${l.id}">Mark Returned</button></td>
            </tr>
        `).join("");
        bindLoanReturnButtons(loansTbody);
    }
}

function renderAdminBooks() {
    const q = state.filters.adminBookSearch.trim().toLowerCase();
    const cat = state.filters.adminBookCategory;
    const avail = state.filters.adminBookAvail;

    const filtered = state.books.filter((b) => {
        const matchesQ = !q ||
            (b.title || "").toLowerCase().includes(q) ||
            (b.author || "").toLowerCase().includes(q) ||
            (b.isbn || "").toLowerCase().includes(q);
        const bookCat = (b.category || "General").trim() || "General";
        const matchesCat = cat === "all" || bookCat === cat;
        const matchesAvail = avail === "all" ||
            (avail === "available" && b.available > 0) ||
            (avail === "unavailable" && b.available <= 0);
        return matchesQ && matchesCat && matchesAvail;
    });

    const tbody = document.getElementById("adminBooksTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No matching books</strong>Try adjusting your search or filters, or add a new book.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((b) => {
        const ratio = b.copies > 0 ? Math.round((b.available / b.copies) * 100) : 0;
        const meterClass = b.available <= 0 ? "empty" : (ratio <= 25 ? "low" : "");
        const statusBadge = b.available > 0
            ? `<span class="badge badge-success">Available</span>`
            : `<span class="badge badge-danger">Checked Out</span>`;

        return `
            <tr>
                <td>#${b.id}</td>
                <td>
                    <span class="cell-title">${escapeHtml(b.title)}</span>
                    <span class="cell-sub">${escapeHtml(b.author)}${b.isbn ? ` · ISBN ${escapeHtml(b.isbn)}` : ""}</span>
                </td>
                <td><span class="badge badge-neutral">${escapeHtml(b.category || "General")}</span></td>
                <td>${escapeHtml(b.shelf_location || "—")}</td>
                <td>
                    <div class="stock-meter">
                        <span>${b.available} / ${b.copies} copies</span>
                        <div class="meter-track"><div class="meter-fill ${meterClass}" style="width:${ratio}%"></div></div>
                    </div>
                </td>
                <td>${statusBadge}</td>
                <td class="text-right">
                    <div class="row-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-book="${b.id}">Edit</button>
                        <button type="button" class="btn btn-soft-danger btn-sm" data-delete-book="${b.id}">Delete</button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    tbody.querySelectorAll("[data-edit-book]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const book = state.books.find((x) => x.id === Number(btn.dataset.editBook));
            if (book) openBookModal(book);
        });
    });

    tbody.querySelectorAll("[data-delete-book]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const book = state.books.find((x) => x.id === Number(btn.dataset.deleteBook));
            if (!book) return;
            openConfirm({
                title: "Delete Book",
                message: `Remove "${book.title}" from the catalog? Past returned loan logs for this title will also be cleared.`,
                confirmLabel: "Delete Book",
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/books/${book.id}`, { method: "DELETE" });
                        showToast(res.status, "success");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

function openBookModal(book = null) {
    document.getElementById("bookForm").reset();
    document.getElementById("bookIdInput").value = book ? book.id : "";
    document.getElementById("bookModalTitle").textContent = book ? "Edit Book" : "Add New Book";
    document.getElementById("bookSubmitBtn").textContent = book ? "Update Book" : "Add Book";

    const catSelect = document.getElementById("bookCategorySelect");
    const defaultCat = state.categories.find((c) => c.name.toLowerCase() === "general") || state.categories[0];

    if (book) {
        document.getElementById("bookTitleInput").value = book.title || "";
        document.getElementById("bookAuthorInput").value = book.author || "";
        catSelect.value = book.category_id ? String(book.category_id) : (defaultCat ? String(defaultCat.id) : "");
        document.getElementById("bookIsbnInput").value = book.isbn || "";
        document.getElementById("bookShelfInput").value = book.shelf_location || "";
        document.getElementById("bookCopiesInput").value = book.copies ?? 1;
        document.getElementById("bookDescInput").value = book.description || "";
    } else {
        if (defaultCat) catSelect.value = String(defaultCat.id);
        document.getElementById("bookCopiesInput").value = 1;
    }

    openModal("bookModal");
}

async function handleSaveBook(e) {
    e.preventDefault();
    const id = document.getElementById("bookIdInput").value;
    const payload = {
        title: document.getElementById("bookTitleInput").value.trim(),
        author: document.getElementById("bookAuthorInput").value.trim(),
        category_id: Number(document.getElementById("bookCategorySelect").value) || null,
        isbn: document.getElementById("bookIsbnInput").value.trim(),
        shelf_location: document.getElementById("bookShelfInput").value.trim(),
        copies: Number(document.getElementById("bookCopiesInput").value),
        description: document.getElementById("bookDescInput").value.trim(),
    };

    try {
        const res = await api(id ? `/books/${id}` : "/books", {
            method: id ? "PUT" : "POST",
            body: JSON.stringify(payload),
        });
        showToast(res.status, "success");
        closeModals();
        await refreshAllData();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function renderAdminRequests() {
    const statusFilter = state.filters.adminReqStatus;
    const q = state.filters.adminReqSearch.trim().toLowerCase();

    const filtered = state.requests.filter((r) => {
        const matchesStatus = statusFilter === "all" || r.status === statusFilter;
        const matchesQ = !q ||
            (r.student || "").toLowerCase().includes(q) ||
            (r.student_name || "").toLowerCase().includes(q) ||
            (r.student_email || "").toLowerCase().includes(q) ||
            (r.book || "").toLowerCase().includes(q);
        return matchesStatus && matchesQ;
    });

    const tbody = document.getElementById("adminRequestsTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><strong>No book requests found</strong>Student borrow requests will appear here.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((r) => {
        const badgeClass = r.status === "approved" ? "badge-success" : (r.status === "rejected" ? "badge-danger" : "badge-warning");
        const actions = r.status === "pending"
            ? `<div class="row-actions">
                    <button type="button" class="btn btn-soft-success btn-sm" data-approve-req="${r.id}" ${r.available <= 0 ? "disabled title='Out of stock'" : ""}>Approve</button>
                    <button type="button" class="btn btn-soft-danger btn-sm" data-reject-req="${r.id}">Reject</button>
               </div>`
            : `<span class="cell-sub">Processed</span>`;

        return `
            <tr>
                <td>#${r.id}</td>
                <td><span class="cell-title">${escapeHtml(r.student_name || r.student_email)}</span><span class="cell-sub">${escapeHtml(r.student_email || "")}</span></td>
                <td><span class="cell-title">${escapeHtml(r.book)}</span><span class="cell-sub">${escapeHtml(r.author)}</span></td>
                <td>${r.available > 0 ? `<span class="badge badge-success">${r.available} avail</span>` : `<span class="badge badge-danger">0 avail</span>`}</td>
                <td>${formatDate(r.request_date)}</td>
                <td>${escapeHtml(r.note || "—")}</td>
                <td><span class="badge ${badgeClass}">${escapeHtml(r.status)}</span></td>
                <td class="text-right">${actions}</td>
            </tr>
        `;
    }).join("");

    bindRequestActionButtons(tbody);
}

function bindRequestActionButtons(container) {
    container.querySelectorAll("[data-approve-req]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                const res = await api(`/approveRequest/${btn.dataset.approveReq}`, { method: "POST" });
                showToast(res.status, "success");
                await refreshAllData();
            } catch (err) {
                showToast(err.message, "error");
            }
        });
    });

    container.querySelectorAll("[data-reject-req]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const reqId = btn.dataset.rejectReq;
            openConfirm({
                title: "Reject Request",
                message: "Decline this student's borrow request?",
                confirmLabel: "Reject Request",
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/rejectRequest/${reqId}`, { method: "POST" });
                        showToast(res.status, "info");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

function renderAdminLoans() {
    const statusFilter = state.filters.adminLoanStatus;
    const q = state.filters.adminLoanSearch.trim().toLowerCase();

    const filtered = state.loans.filter((l) => {
        const matchesStatus =
            statusFilter === "all" ||
            (statusFilter === "issued" && l.status === "issued") ||
            (statusFilter === "returned" && l.status === "returned") ||
            (statusFilter === "overdue" && l.status === "issued" && l.is_overdue);
        const matchesQ = !q ||
            (l.student || "").toLowerCase().includes(q) ||
            (l.student_name || "").toLowerCase().includes(q) ||
            (l.student_email || "").toLowerCase().includes(q) ||
            (l.book || "").toLowerCase().includes(q);
        return matchesStatus && matchesQ;
    });

    const tbody = document.getElementById("adminLoansTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><strong>No circulation records</strong>Issued and returned books will appear here.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((l) => {
        let statusBadge = `<span class="badge badge-success">Returned</span>`;
        if (l.status === "issued") {
            statusBadge = l.is_overdue
                ? `<span class="badge badge-danger">${l.days_overdue}d Overdue</span>`
                : `<span class="badge badge-primary">Active Loan</span>`;
        }
        const action = l.status === "issued"
            ? `<button type="button" class="btn btn-secondary btn-sm" data-return-loan="${l.id}">Mark Returned</button>`
            : `<span class="cell-sub">Completed</span>`;

        return `
            <tr>
                <td>#${l.id}</td>
                <td><span class="cell-title">${escapeHtml(l.student_name || l.student_email)}</span><span class="cell-sub">${escapeHtml(l.student_email || "")}</span></td>
                <td><span class="cell-title">${escapeHtml(l.book)}</span><span class="cell-sub">${escapeHtml(l.author)}</span></td>
                <td>${formatDate(l.issue_date)}</td>
                <td>${formatDate(l.due_date)}</td>
                <td>${formatDate(l.return_date)}</td>
                <td>${statusBadge}</td>
                <td class="text-right">${action}</td>
            </tr>
        `;
    }).join("");

    bindLoanReturnButtons(tbody);
}

function bindLoanReturnButtons(container) {
    container.querySelectorAll("[data-return-loan]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const issueId = Number(btn.dataset.returnLoan);
            openConfirm({
                title: "Confirm Book Return",
                message: "Mark this loan as returned and restore 1 copy to available shelf stock?",
                confirmLabel: "Mark Returned",
                danger: false,
                onConfirm: async () => {
                    try {
                        const res = await api("/return", {
                            method: "POST",
                            body: JSON.stringify({ issue_id: issueId }),
                        });
                        showToast(res.status, "success");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

function openIssueModal(preselectedStudentId = null) {
    const studentSelect = document.getElementById("issueStudentSelect");
    const bookSelect = document.getElementById("issueBookSelect");

    if (state.students.length === 0) {
        showToast("Register at least one student before issuing books", "warning");
        return;
    }

    const availableBooks = state.books.filter((b) => b.available > 0);
    if (availableBooks.length === 0) {
        showToast("No available book copies to issue right now", "warning");
        return;
    }

    studentSelect.innerHTML = state.students.map((s) => {
        const label = s.full_name ? `${s.full_name} (${s.email})` : s.email;
        return `<option value="${s.id}">${escapeHtml(label)}</option>`;
    }).join("");

    if (preselectedStudentId) {
        studentSelect.value = String(preselectedStudentId);
    }

    bookSelect.innerHTML = availableBooks.map((b) =>
        `<option value="${b.id}">${escapeHtml(b.title)} — ${escapeHtml(b.author)} (${b.available} avail)</option>`
    ).join("");

    document.getElementById("issueDueDaysInput").value = 14;
    openModal("issueModal");
}

async function handleAdminIssue(e) {
    e.preventDefault();
    const user_id = Number(document.getElementById("issueStudentSelect").value);
    const book_id = Number(document.getElementById("issueBookSelect").value);
    const due_days = Number(document.getElementById("issueDueDaysInput").value) || 14;

    try {
        const res = await api("/admin/issue", {
            method: "POST",
            body: JSON.stringify({ user_id, book_id, due_days }),
        });
        showToast(res.status, "success");
        closeModals();
        await refreshAllData();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function renderAdminCategories() {
    const q = state.filters.adminCategorySearch.trim().toLowerCase();
    const filtered = state.categories.filter((c) =>
        !q ||
        (c.name || "").toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
    );

    const tbody = document.getElementById("adminCategoriesTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><strong>No categories found</strong>Add a category to organize catalog books.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((c) => {
        const isGeneral = c.name.toLowerCase() === "general";
        return `
            <tr>
                <td>#${c.id}</td>
                <td><span class="cell-title">${escapeHtml(c.name)}</span></td>
                <td>${escapeHtml(c.description || "—")}</td>
                <td>${c.book_count} title(s)</td>
                <td>${c.available_copies} / ${c.total_copies} avail</td>
                <td class="text-right">
                    <div class="row-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-cat="${c.id}">Edit</button>
                        ${isGeneral ? "" : `<button type="button" class="btn btn-soft-danger btn-sm" data-delete-cat="${c.id}">Delete</button>`}
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    tbody.querySelectorAll("[data-edit-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const cat = state.categories.find((x) => x.id === Number(btn.dataset.editCat));
            if (cat) openCategoryModal(cat);
        });
    });

    tbody.querySelectorAll("[data-delete-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const cat = state.categories.find((x) => x.id === Number(btn.dataset.deleteCat));
            if (!cat) return;
            openConfirm({
                title: "Delete Category",
                message: `Delete category "${cat.name}"? Books in this category will be moved to General.`,
                confirmLabel: "Delete Category",
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/categories/${cat.id}`, { method: "DELETE" });
                        showToast(res.status, "success");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function openCategoryModal(cat = null) {
    document.getElementById("categoryForm").reset();
    document.getElementById("categoryIdInput").value = cat ? cat.id : "";
    document.getElementById("categoryModalTitle").textContent = cat ? "Edit Category" : "Add Category";
    document.getElementById("categorySubmitBtn").textContent = cat ? "Update Category" : "Save Category";

    if (cat) {
        document.getElementById("categoryNameInput").value = cat.name || "";
        document.getElementById("categoryDescInput").value = cat.description || "";
    }
    openModal("categoryModal");
}

async function handleSaveCategory(e) {
    e.preventDefault();
    const id = document.getElementById("categoryIdInput").value;
    const payload = {
        name: document.getElementById("categoryNameInput").value.trim(),
        description: document.getElementById("categoryDescInput").value.trim(),
    };
    try {
        const res = await api(id ? `/categories/${id}` : "/categories", {
            method: id ? "PUT" : "POST",
            body: JSON.stringify(payload),
        });
        showToast(res.status, "success");
        closeModals();
        await refreshAllData();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function renderAdminFines() {
    const statusFilter = state.filters.adminFineStatus;
    const q = state.filters.adminFineSearch.trim().toLowerCase();

    const filtered = state.fines.filter((f) => {
        const matchesStatus = statusFilter === "all" || f.status === statusFilter;
        const matchesQ = !q ||
            (f.student_name || "").toLowerCase().includes(q) ||
            (f.student_email || "").toLowerCase().includes(q) ||
            (f.book || "").toLowerCase().includes(q);
        return matchesStatus && matchesQ;
    });

    const tbody = document.getElementById("adminFinesTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><strong>No fine records</strong>Overdue fines are generated automatically when loans pass their due date.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        const actions = f.status === "unpaid"
            ? `<div class="row-actions">
                    <button type="button" class="btn btn-soft-success btn-sm" data-pay-fine="${f.id}">Mark Paid</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-waive-fine="${f.id}">Waive</button>
               </div>`
            : `<span class="cell-sub">Settled</span>`;

        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.student_name)}</span><span class="cell-sub">${escapeHtml(f.student_email)}</span></td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
                <td class="text-right">${actions}</td>
            </tr>
        `;
    }).join("");

    tbody.querySelectorAll("[data-pay-fine]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                const res = await api(`/fines/${btn.dataset.payFine}/pay`, { method: "POST" });
                showToast(res.status, "success");
                await refreshAllData();
            } catch (err) {
                showToast(err.message, "error");
            }
        });
    });

    tbody.querySelectorAll("[data-waive-fine]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const fineId = Number(btn.dataset.waiveFine);
            openConfirm({
                title: "Waive Fine",
                message: "Waive this overdue fine for the student?",
                confirmLabel: "Waive Fine",
                danger: false,
                onConfirm: async () => {
                    try {
                        const res = await api(`/fines/${fineId}/waive`, { method: "POST" });
                        showToast(res.status, "info");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderAdminStudents() {
    const q = state.filters.adminStudentSearch.trim().toLowerCase();
    const filtered = state.students.filter((s) =>
        !q ||
        (s.full_name || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q)
    );

    const tbody = document.getElementById("adminStudentsTbody");
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><strong>No students found</strong>Register a new student member to get started.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((s) => `
        <tr>
            <td>#${s.id}</td>
            <td>
                <span class="cell-title">${escapeHtml(s.full_name || s.email)}</span>
            </td>
            <td>${escapeHtml(s.email || "—")}</td>
            <td>${s.active_loans > 0 ? `<span class="badge badge-primary">${s.active_loans} active</span>` : `<span class="badge badge-neutral">0</span>`}</td>
            <td>${s.total_loans}</td>
            <td>${s.pending_requests > 0 ? `<span class="badge badge-warning">${s.pending_requests} pending</span>` : "0"}</td>
            <td>${Number(s.unpaid_fines) > 0 ? `<span class="badge badge-danger">${formatCurrency(s.unpaid_fines)}</span>` : `<span class="badge badge-neutral">$0.00</span>`}</td>
            <td class="text-right">
                <div class="row-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-issue-to="${s.id}">Issue Book</button>
                    <button type="button" class="btn btn-soft-danger btn-sm" data-delete-student="${s.id}">Remove</button>
                </div>
            </td>
        </tr>
    `).join("");

    tbody.querySelectorAll("[data-issue-to]").forEach((btn) => {
        btn.addEventListener("click", () => openIssueModal(Number(btn.dataset.issueTo)));
    });

    tbody.querySelectorAll("[data-delete-student]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const stu = state.students.find((x) => x.id === Number(btn.dataset.deleteStudent));
            if (!stu) return;
            openConfirm({
                title: "Remove Student",
                message: `Remove member "${stu.full_name || stu.email}" from the library?`,
                confirmLabel: "Remove Member",
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/students/${stu.id}`, { method: "DELETE" });
                        showToast(res.status, "success");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

function openStudentModal() {
    document.getElementById("studentForm").reset();
    openModal("studentModal");
}

async function handleAddStudent(e) {
    e.preventDefault();
    const payload = {
        full_name: document.getElementById("studentFullNameInput").value.trim(),
        email: document.getElementById("studentEmailInput").value.trim(),
        password: document.getElementById("studentPasswordInput").value,
    };
    try {
        const res = await api("/addStudent", {
            method: "POST",
            body: JSON.stringify(payload),
        });
        showToast(res.status, "success");
        closeModals();
        await refreshAllData();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function bindStudentEvents() {
    document.getElementById("studentBookSearch").addEventListener("input", (e) => {
        state.filters.studentBookSearch = e.target.value;
        renderStudentCatalog();
    });
    document.getElementById("studentBookCategory").addEventListener("change", (e) => {
        state.filters.studentBookCategory = e.target.value;
        renderStudentCatalog();
    });
    document.getElementById("studentBookAvail").addEventListener("change", (e) => {
        state.filters.studentBookAvail = e.target.value;
        renderStudentCatalog();
    });

    document.querySelectorAll("[data-catalog-layout]").forEach((btn) => {
        btn.addEventListener("click", () => {
            state.catalogLayout = btn.dataset.catalogLayout;
            document.querySelectorAll("[data-catalog-layout]").forEach((b) =>
                b.classList.toggle("active", b.dataset.catalogLayout === state.catalogLayout)
            );
            renderStudentCatalog();
        });
    });

    document.querySelectorAll("#studentLoanFilterPills .pill").forEach((pill) => {
        pill.addEventListener("click", () => {
            document.querySelectorAll("#studentLoanFilterPills .pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            state.filters.studentLoanStatus = pill.dataset.sloanFilter;
            renderStudentLoans();
        });
    });

    document.getElementById("requestBookForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const book_id = Number(document.getElementById("detailBookId").value);
        const note = document.getElementById("requestNoteInput").value.trim();
        await submitBookRequest(book_id, note, true);
    });
}

function updateStudentNavBadges() {
    const loansBadge = document.getElementById("navMyLoansBadge");
    const reqBadge = document.getElementById("navMyReqBadge");
    const finesBadge = document.getElementById("navMyFinesBadge");
    const activeLoans = state.stats?.active_loans || 0;
    const pendingReqs = state.stats?.pending_requests || 0;
    const unpaidFines = state.stats?.unpaid_fines_count || 0;

    loansBadge.textContent = activeLoans;
    loansBadge.classList.toggle("hidden", activeLoans === 0);

    reqBadge.textContent = pendingReqs;
    reqBadge.classList.toggle("hidden", pendingReqs === 0);

    finesBadge.textContent = unpaidFines;
    finesBadge.classList.toggle("hidden", unpaidFines === 0);
}

function getStudentBookState(bookId) {
    const isBorrowed = state.myLoans.some((l) => l.book_id === bookId && l.status === "issued");
    const isPending = state.myRequests.some((r) => r.book_id === bookId && r.status === "pending");
    return { isBorrowed, isPending };
}

function renderStudentOverview() {
    const s = state.stats || {};
    document.getElementById("studentKpiGrid").innerHTML = `
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Currently Borrowed</span>
                <div class="kpi-icon"><span class="icon icon-sm" style="--icon: url('/icons/book.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.active_loans ?? 0}</div>
            <div class="kpi-foot">${s.overdue_loans > 0 ? `${s.overdue_loans} overdue item(s)` : "All loans on schedule"}</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Pending Requests</span>
                <div class="kpi-icon amber"><span class="icon icon-sm" style="--icon: url('/icons/message.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.pending_requests ?? 0}</div>
            <div class="kpi-foot">Awaiting librarian approval</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Books Returned</span>
                <div class="kpi-icon success"><span class="icon icon-sm" style="--icon: url('/icons/check.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.returned_count ?? 0}</div>
            <div class="kpi-foot">Completed borrowings</div>
        </div>
        <div class="kpi-card">
            <div class="kpi-top">
                <span class="kpi-label">Library Collection</span>
                <div class="kpi-icon"><span class="icon icon-sm" style="--icon: url('/icons/search.svg')" aria-hidden="true"></span></div>
            </div>
            <div class="kpi-value">${s.total_titles ?? 0}</div>
            <div class="kpi-foot">${s.unpaid_fines_count > 0 ? `${formatCurrency(s.unpaid_fines_total)} unpaid fine(s)` : `${s.available_copies ?? 0} copies available now`}</div>
        </div>
    `;

    const loansEl = document.getElementById("studentOverviewLoans");
    const active = state.myLoans.filter((l) => l.status === "issued");
    if (active.length === 0) {
        loansEl.innerHTML = `<div class="empty-state"><strong>No active loans</strong>Browse the catalog to request your next book.</div>`;
    } else {
        loansEl.innerHTML = active.slice(0, 5).map((l) => `
            <div class="stack-item">
                <div class="stack-item-info">
                    <strong>${escapeHtml(l.title)}</strong>
                    <span>Due ${formatDate(l.due_date)} ${l.is_overdue ? `· <strong style="color:var(--danger)">${l.days_overdue}d overdue</strong>` : ""}</span>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-student-return="${l.issue_id}">Return</button>
            </div>
        `).join("");
        bindStudentReturnButtons(loansEl);
    }

    const catEl = document.getElementById("studentOverviewCatalog");
    const picks = state.books.filter((b) => b.available > 0).slice(0, 5);
    if (picks.length === 0) {
        catEl.innerHTML = `<div class="empty-state"><strong>No copies available</strong>Check back shortly or view all titles.</div>`;
    } else {
        catEl.innerHTML = picks.map((b) => {
            const { isBorrowed, isPending } = getStudentBookState(b.id);
            let btn = `<button type="button" class="btn btn-primary btn-sm" data-quick-req="${b.id}">Request</button>`;
            if (isBorrowed) btn = `<span class="badge badge-primary">Borrowed</span>`;
            else if (isPending) btn = `<span class="badge badge-warning">Requested</span>`;

            return `
                <div class="stack-item">
                    <div class="stack-item-info">
                        <strong>${escapeHtml(b.title)}</strong>
                        <span>${escapeHtml(b.author)} · ${b.available} avail</span>
                    </div>
                    ${btn}
                </div>
            `;
        }).join("");
        catEl.querySelectorAll("[data-quick-req]").forEach((btn) => {
            btn.addEventListener("click", () => submitBookRequest(Number(btn.dataset.quickReq)));
        });
    }
}

function renderStudentCatalog() {
    const q = state.filters.studentBookSearch.trim().toLowerCase();
    const cat = state.filters.studentBookCategory;
    const avail = state.filters.studentBookAvail;

    const filtered = state.books.filter((b) => {
        const matchesQ = !q ||
            (b.title || "").toLowerCase().includes(q) ||
            (b.author || "").toLowerCase().includes(q) ||
            (b.isbn || "").toLowerCase().includes(q);
        const bookCat = (b.category || "General").trim() || "General";
        const matchesCat = cat === "all" || bookCat === cat;
        const matchesAvail = avail === "all" || b.available > 0;
        return matchesQ && matchesCat && matchesAvail;
    });

    const gridEl = document.getElementById("studentCatalogGrid");
    const tableWrap = document.getElementById("studentCatalogTableWrap");
    const tbody = document.getElementById("studentCatalogTbody");

    const isGrid = state.catalogLayout === "grid";
    gridEl.classList.toggle("hidden", !isGrid);
    tableWrap.classList.toggle("hidden", isGrid);

    if (filtered.length === 0) {
        const empty = `<div class="empty-state"><strong>No matching books found</strong>Try clearing your search or category filter.</div>`;
        if (isGrid) {
            gridEl.innerHTML = `<div style="grid-column: 1 / -1;">${empty}</div>`;
        } else {
            tbody.innerHTML = `<tr><td colspan="5">${empty}</td></tr>`;
        }
        return;
    }

    if (isGrid) {
        gridEl.innerHTML = filtered.map((b) => {
            const { isBorrowed, isPending } = getStudentBookState(b.id);
            const availBadge = b.available > 0
                ? `<span class="badge badge-success">${b.available} of ${b.copies} avail</span>`
                : `<span class="badge badge-danger">Checked Out</span>`;

            let actionBtn = `<button type="button" class="btn btn-primary btn-sm" data-req-book="${b.id}">Request Book</button>`;
            if (isBorrowed) {
                actionBtn = `<button type="button" class="btn btn-secondary btn-sm" disabled>Borrowed</button>`;
            } else if (isPending) {
                actionBtn = `<button type="button" class="btn btn-secondary btn-sm" disabled>Requested</button>`;
            }

            return `
                <article class="book-card">
                    <div>
                        <div class="book-card-top">
                            <span class="badge badge-neutral">${escapeHtml(b.category || "General")}</span>
                            ${availBadge}
                        </div>
                        <h3 class="book-card-title">${escapeHtml(b.title)}</h3>
                        <p class="book-card-author">by ${escapeHtml(b.author)}</p>
                        <div class="book-card-meta">
                            ${b.shelf_location ? `<span>Shelf: ${escapeHtml(b.shelf_location)}</span>` : ""}
                            ${b.isbn ? `<span>ISBN: ${escapeHtml(b.isbn)}</span>` : ""}
                        </div>
                    </div>
                    <div class="book-card-actions">
                        <button type="button" class="btn btn-ghost btn-sm" data-view-book="${b.id}">Details</button>
                        ${actionBtn}
                    </div>
                </article>
            `;
        }).join("");
        bindCatalogActions(gridEl);
    } else {
        tbody.innerHTML = filtered.map((b) => {
            const { isBorrowed, isPending } = getStudentBookState(b.id);
            let actionBtn = `<button type="button" class="btn btn-primary btn-sm" data-req-book="${b.id}">Request</button>`;
            if (isBorrowed) actionBtn = `<span class="badge badge-primary">Borrowed</span>`;
            else if (isPending) actionBtn = `<span class="badge badge-warning">Requested</span>`;

            return `
                <tr>
                    <td>
                        <span class="cell-title">${escapeHtml(b.title)}</span>
                        <span class="cell-sub">${escapeHtml(b.author)}${b.isbn ? ` · ISBN ${escapeHtml(b.isbn)}` : ""}</span>
                    </td>
                    <td><span class="badge badge-neutral">${escapeHtml(b.category || "General")}</span></td>
                    <td>${escapeHtml(b.shelf_location || "—")}</td>
                    <td>${b.available > 0 ? `<span class="badge badge-success">${b.available} / ${b.copies}</span>` : `<span class="badge badge-danger">0 / ${b.copies}</span>`}</td>
                    <td class="text-right">
                        <div class="row-actions">
                            <button type="button" class="btn btn-ghost btn-sm" data-view-book="${b.id}">Details</button>
                            ${actionBtn}
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
        bindCatalogActions(tbody);
    }
}

function bindCatalogActions(container) {
    container.querySelectorAll("[data-req-book]").forEach((btn) => {
        btn.addEventListener("click", () => submitBookRequest(Number(btn.dataset.reqBook)));
    });
    container.querySelectorAll("[data-view-book]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const book = state.books.find((x) => x.id === Number(btn.dataset.viewBook));
            if (book) openBookDetailModal(book);
        });
    });
}

function openBookDetailModal(book) {
    const { isBorrowed, isPending } = getStudentBookState(book.id);
    document.getElementById("detailBookId").value = book.id;
    document.getElementById("detailCategory").textContent = book.category || "General";
    document.getElementById("detailTitle").textContent = book.title;
    document.getElementById("detailAuthor").textContent = `by ${book.author}`;
    document.getElementById("detailIsbn").textContent = book.isbn || "Not listed";
    document.getElementById("detailShelf").textContent = book.shelf_location || "General Stack";
    document.getElementById("detailAvailability").textContent = `${book.available} of ${book.copies} available`;
    document.getElementById("detailDescription").textContent = book.description || "No synopsis has been added for this title yet.";
    document.getElementById("requestNoteInput").value = "";

    const btn = document.getElementById("detailRequestBtn");
    if (isBorrowed) {
        btn.disabled = true;
        btn.textContent = "Currently Borrowed";
    } else if (isPending) {
        btn.disabled = true;
        btn.textContent = "Request Pending";
    } else {
        btn.disabled = false;
        btn.textContent = "Submit Request";
    }

    openModal("bookDetailModal");
}

async function submitBookRequest(bookId, note = "", closeAfter = false) {
    try {
        const res = await api("/requestBook", {
            method: "POST",
            body: JSON.stringify({ book_id: bookId, note }),
        });
        showToast(res.status, "success");
        if (closeAfter) closeModals();
        await refreshAllData();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function renderStudentLoans() {
    const filter = state.filters.studentLoanStatus;
    const filtered = state.myLoans.filter((l) => filter === "all" || l.status === filter);
    const tbody = document.getElementById("studentLoansTbody");

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><strong>No loan records</strong>Borrowed books will appear here once approved.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((l) => {
        let badge = `<span class="badge badge-success">Returned</span>`;
        if (l.status === "issued") {
            badge = l.is_overdue
                ? `<span class="badge badge-danger">${l.days_overdue}d Overdue</span>`
                : `<span class="badge badge-primary">Active Loan</span>`;
        }
        const action = l.status === "issued"
            ? `<button type="button" class="btn btn-primary btn-sm" data-student-return="${l.issue_id}">Return Book</button>`
            : `<span class="cell-sub">Completed</span>`;

        return `
            <tr>
                <td>#${l.issue_id}</td>
                <td><span class="cell-title">${escapeHtml(l.title)}</span><span class="cell-sub">${escapeHtml(l.author)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(l.category || "General")}</span></td>
                <td>${formatDate(l.issue_date)}</td>
                <td>${formatDate(l.due_date)}</td>
                <td>${formatDate(l.return_date)}</td>
                <td>${badge}</td>
                <td class="text-right">${action}</td>
            </tr>
        `;
    }).join("");

    bindStudentReturnButtons(tbody);
}

function bindStudentReturnButtons(container) {
    container.querySelectorAll("[data-student-return]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const issueId = Number(btn.dataset.studentReturn);
            openConfirm({
                title: "Return Book",
                message: "Confirm returning this book to the library?",
                confirmLabel: "Return Book",
                danger: false,
                onConfirm: async () => {
                    try {
                        const res = await api("/return", {
                            method: "POST",
                            body: JSON.stringify({ issue_id: issueId }),
                        });
                        showToast(res.status, "success");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

function renderStudentRequests() {
    const tbody = document.getElementById("studentRequestsTbody");
    if (state.myRequests.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No requests yet</strong>Explore the catalog and request a book to borrow.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myRequests.map((r) => {
        const badgeClass = r.status === "approved" ? "badge-success" : (r.status === "rejected" ? "badge-danger" : "badge-warning");
        const action = r.status === "pending"
            ? `<button type="button" class="btn btn-soft-danger btn-sm" data-cancel-req="${r.id}">Cancel</button>`
            : `<span class="cell-sub">—</span>`;

        return `
            <tr>
                <td>#${r.id}</td>
                <td><span class="cell-title">${escapeHtml(r.title)}</span><span class="cell-sub">${escapeHtml(r.author)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(r.category || "General")}</span></td>
                <td>${formatDate(r.request_date)}</td>
                <td>${escapeHtml(r.note || "—")}</td>
                <td><span class="badge ${badgeClass}">${escapeHtml(r.status)}</span></td>
                <td class="text-right">${action}</td>
            </tr>
        `;
    }).join("");

    tbody.querySelectorAll("[data-cancel-req]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const reqId = Number(btn.dataset.cancelReq);
            openConfirm({
                title: "Cancel Request",
                message: "Withdraw this pending borrow request?",
                confirmLabel: "Withdraw Request",
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/cancelRequest/${reqId}`, { method: "POST" });
                        showToast(res.status, "info");
                        await refreshAllData();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                },
            });
        });
    });
}

function renderStudentFines() {
    const tbody = document.getElementById("studentFinesTbody");
    if (state.myFines.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><strong>No overdue fines</strong>Return borrowed books on time to keep your account clear.</div></td></tr>`;
        return;
    }

    tbody.innerHTML = state.myFines.map((f) => {
        const badgeClass = f.status === "paid" ? "badge-success" : (f.status === "waived" ? "badge-neutral" : "badge-danger");
        return `
            <tr>
                <td>#${f.id}</td>
                <td><span class="cell-title">${escapeHtml(f.book)}</span><span class="cell-sub">${escapeHtml(f.author)}</span></td>
                <td>${formatDate(f.due_date)}</td>
                <td>${f.days_overdue} day(s)</td>
                <td><strong>${formatCurrency(f.amount)}</strong></td>
                <td><span class="badge ${badgeClass}">${escapeHtml(f.status)}</span></td>
                <td>${formatDate(f.paid_at)}</td>
            </tr>
        `;
    }).join("");
}

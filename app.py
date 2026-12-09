from datetime import date, datetime, timedelta
from decimal import Decimal
from functools import wraps
import os

from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_connection, init_db

app = Flask(__name__)
app.secret_key = os.environ.get("LMS_SECRET_KEY", "library_secret_key")

ALLOWED_STATIC_FILES = {"index.html", "style.css", "script.js", "favicon.ico"}
FINE_RATE_PER_DAY = 2.00

init_db()


def _serialize_value(val):
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    if isinstance(val, Decimal):
        return float(val)
    return val


def _serialize_rows(rows):
    return [{k: _serialize_value(v) for k, v in row.items()} for row in rows]


def _serialize_row(row):
    if not row:
        return None
    return {k: _serialize_value(v) for k, v in row.items()}


def _verify_password(stored_password, raw_password):
    if not stored_password or raw_password is None:
        return False
    if stored_password.startswith(("pbkdf2:", "scrypt:")):
        return check_password_hash(stored_password, raw_password)
    return stored_password == raw_password


def _resolve_category_id(cur, category_id=None, category_name=None):
    if category_id:
        cur.execute("SELECT id FROM categories WHERE id=%s", (category_id,))
        row = cur.fetchone()
        if row:
            return row["id"]

    name = (category_name or "General").strip() or "General"
    cur.execute("SELECT id FROM categories WHERE LOWER(name)=LOWER(%s)", (name,))
    row = cur.fetchone()
    if row:
        return row["id"]

    cur.execute("INSERT INTO categories (name) VALUES (%s)", (name,))
    return cur.lastrowid


def _sync_overdue_fines(cur):
    cur.execute("""
        SELECT
            ir.id AS issue_id,
            ir.user_id,
            GREATEST(
                0,
                DATEDIFF(
                    CASE WHEN ir.status='returned' THEN COALESCE(ir.return_date, NOW()) ELSE NOW() END,
                    COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY))
                )
            ) AS days_overdue
        FROM issue_records ir
        WHERE (
            ir.status = 'issued'
            AND COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) < NOW()
        ) OR (
            ir.status = 'returned'
            AND ir.return_date IS NOT NULL
            AND ir.return_date > COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY))
        )
    """)
    overdue_rows = cur.fetchall()
    for row in overdue_rows:
        days = int(row["days_overdue"] or 0)
        if days <= 0:
            continue
        amount = round(days * FINE_RATE_PER_DAY, 2)
        cur.execute("""
            INSERT INTO fines (issue_id, user_id, days_overdue, amount, status)
            VALUES (%s, %s, %s, %s, 'unpaid')
            ON DUPLICATE KEY UPDATE
                days_overdue = IF(status='unpaid', VALUES(days_overdue), days_overdue),
                amount = IF(status='unpaid', VALUES(amount), amount)
        """, (row["issue_id"], row["user_id"], days, amount))


def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if not session.get("user_id"):
            return jsonify({"status": "Authentication required"}), 401
        return f(*args, **kwargs)
    return wrapper


def admin_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if session.get("role") != "admin":
            return jsonify({"status": "Admin access required"}), 403
        return f(*args, **kwargs)
    return wrapper


def student_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if session.get("role") != "student":
            return jsonify({"status": "Student access required"}), 403
        return f(*args, **kwargs)
    return wrapper


@app.route("/")
def home():
    return send_from_directory(os.path.dirname(os.path.abspath(__file__)), "index.html")


@app.route("/icons/<path:filename>")
def serve_icon(filename):
    if not filename.endswith(".svg") or "/" in filename or "\\" in filename:
        return jsonify({"status": "Not found"}), 404
    icons_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")
    return send_from_directory(icons_dir, filename)


@app.route("/<path:filename>")
def serve_static(filename):
    if filename not in ALLOWED_STATIC_FILES:
        return jsonify({"status": "Not found"}), 404
    return send_from_directory(os.path.dirname(os.path.abspath(__file__)), filename)


@app.route("/me", methods=["GET"])
def me():
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"authenticated": False, "user": None})

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT id, full_name, email, role, created_at FROM users WHERE id=%s",
            (user_id,),
        )
        user = cur.fetchone()
        if not user:
            session.clear()
            return jsonify({"authenticated": False, "user": None})
        return jsonify({"authenticated": True, "user": _serialize_row(user)})
    finally:
        con.close()


@app.route("/signup", methods=["POST"])
def signup():
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    role = data.get("role", "student")

    if role not in ("student", "admin"):
        return jsonify({"status": "Invalid role"}), 400
    if len(full_name) < 2:
        return jsonify({"status": "Full name (min 2 chars) is required"}), 400
    if "@" not in email or "." not in email.split("@")[-1]:
        return jsonify({"status": "A valid email address is required"}), 400
    if len(password) < 3:
        return jsonify({"status": "Password must be at least 3 characters"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(%s)", (email,))
        if cur.fetchone():
            return jsonify({"status": "An account with this email already exists"}), 400

        hashed = generate_password_hash(password)
        cur.execute(
            "INSERT INTO users (full_name, email, password, role) VALUES (%s, %s, %s, %s)",
            (full_name, email, hashed, role),
        )
        con.commit()
        user_id = cur.lastrowid

        session["user_id"] = user_id
        session["email"] = email
        session["role"] = role

        return jsonify({
            "status": f"Account created successfully as {role}",
            "user": {
                "id": user_id,
                "full_name": full_name,
                "email": email,
                "role": role,
            },
        }), 201
    finally:
        con.close()


@app.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    expected_role = data.get("expected_role")

    if not email or not password:
        return jsonify({"status": "Email and password are required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT id, full_name, email, password, role FROM users WHERE LOWER(email)=LOWER(%s) LIMIT 1",
            (email,),
        )
        user = cur.fetchone()
        if not user or not _verify_password(user["password"], password):
            return jsonify({"status": "Invalid email or password"}), 401

        if expected_role and user["role"] != expected_role:
            return jsonify({"status": f"This account is registered as {user['role']}, not {expected_role}"}), 403

        if not user["password"].startswith(("pbkdf2:", "scrypt:")):
            cur.execute(
                "UPDATE users SET password=%s WHERE id=%s",
                (generate_password_hash(password), user["id"]),
            )
            con.commit()

        session["user_id"] = user["id"]
        session["email"] = user["email"]
        session["role"] = user["role"]

        return jsonify({
            "status": f"Login successful as {user['role']}",
            "user": {
                "id": user["id"],
                "full_name": user["full_name"],
                "email": user["email"],
                "role": user["role"],
            },
        })
    finally:
        con.close()


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"status": "Logged out successfully"})


@app.route("/dashboard/stats", methods=["GET"])
@login_required
def dashboard_stats():
    role = session.get("role")
    user_id = session.get("user_id")
    con = get_connection()
    try:
        cur = con.cursor()
        _sync_overdue_fines(cur)
        con.commit()

        if role == "admin":
            cur.execute("""
                SELECT
                    COUNT(*) AS total_titles,
                    COALESCE(SUM(copies), 0) AS total_copies,
                    COALESCE(SUM(available), 0) AS available_copies,
                    COALESCE(SUM(copies - available), 0) AS checked_out_copies
                FROM books
            """)
            book_stats = cur.fetchone()

            cur.execute("SELECT COUNT(*) AS total_students FROM users WHERE role='student'")
            student_count = cur.fetchone()["total_students"]

            cur.execute("SELECT COUNT(*) AS pending_requests FROM book_requests WHERE status='pending'")
            pending_requests = cur.fetchone()["pending_requests"]

            cur.execute("""
                SELECT
                    COUNT(*) AS active_loans,
                    SUM(CASE WHEN COALESCE(due_date, DATE_ADD(issue_date, INTERVAL 14 DAY)) < NOW() THEN 1 ELSE 0 END) AS overdue_loans
                FROM issue_records
                WHERE status='issued'
            """)
            loan_stats = cur.fetchone()

            cur.execute("""
                SELECT
                    COUNT(*) AS unpaid_fines_count,
                    COALESCE(SUM(amount), 0) AS unpaid_fines_total
                FROM fines
                WHERE status='unpaid'
            """)
            fine_stats = cur.fetchone()

            cur.execute("""
                SELECT
                    COALESCE(c.name, 'General') AS category,
                    COUNT(b.id) AS titles,
                    COALESCE(SUM(b.copies), 0) AS copies,
                    COALESCE(SUM(b.available), 0) AS available
                FROM books b
                LEFT JOIN categories c ON c.id = b.category_id
                GROUP BY COALESCE(c.name, 'General')
                ORDER BY copies DESC
            """)
            categories = cur.fetchall()

            return jsonify({
                "total_titles": int(book_stats["total_titles"] or 0),
                "total_copies": int(book_stats["total_copies"] or 0),
                "available_copies": int(book_stats["available_copies"] or 0),
                "checked_out_copies": int(book_stats["checked_out_copies"] or 0),
                "total_students": int(student_count or 0),
                "pending_requests": int(pending_requests or 0),
                "active_loans": int(loan_stats["active_loans"] or 0),
                "overdue_loans": int(loan_stats["overdue_loans"] or 0),
                "unpaid_fines_count": int(fine_stats["unpaid_fines_count"] or 0),
                "unpaid_fines_total": float(fine_stats["unpaid_fines_total"] or 0),
                "categories": [
                    {
                        "category": c["category"],
                        "titles": int(c["titles"]),
                        "copies": int(c["copies"]),
                        "available": int(c["available"]),
                    }
                    for c in categories
                ],
            })

        cur.execute("""
            SELECT
                SUM(CASE WHEN status='issued' THEN 1 ELSE 0 END) AS active_loans,
                SUM(CASE WHEN status='returned' THEN 1 ELSE 0 END) AS returned_count,
                SUM(CASE WHEN status='issued' AND COALESCE(due_date, DATE_ADD(issue_date, INTERVAL 14 DAY)) < NOW() THEN 1 ELSE 0 END) AS overdue_loans
            FROM issue_records
            WHERE user_id=%s
        """, (user_id,))
        my_loans = cur.fetchone()

        cur.execute(
            "SELECT COUNT(*) AS pending_requests FROM book_requests WHERE user_id=%s AND status='pending'",
            (user_id,),
        )
        pending_requests = cur.fetchone()["pending_requests"]

        cur.execute("""
            SELECT
                COUNT(*) AS unpaid_fines_count,
                COALESCE(SUM(amount), 0) AS unpaid_fines_total
            FROM fines
            WHERE user_id=%s AND status='unpaid'
        """, (user_id,))
        my_fines = cur.fetchone()

        cur.execute(
            "SELECT COUNT(*) AS total_titles, COALESCE(SUM(available), 0) AS available_copies FROM books"
        )
        catalog = cur.fetchone()

        return jsonify({
            "active_loans": int(my_loans["active_loans"] or 0),
            "returned_count": int(my_loans["returned_count"] or 0),
            "overdue_loans": int(my_loans["overdue_loans"] or 0),
            "pending_requests": int(pending_requests or 0),
            "unpaid_fines_count": int(my_fines["unpaid_fines_count"] or 0),
            "unpaid_fines_total": float(my_fines["unpaid_fines_total"] or 0),
            "total_titles": int(catalog["total_titles"] or 0),
            "available_copies": int(catalog["available_copies"] or 0),
        })
    finally:
        con.close()


@app.route("/categories", methods=["GET"])
@login_required
def get_categories():
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                c.id,
                c.name,
                c.description,
                c.created_at,
                COUNT(b.id) AS book_count,
                COALESCE(SUM(b.copies), 0) AS total_copies,
                COALESCE(SUM(b.available), 0) AS available_copies
            FROM categories c
            LEFT JOIN books b ON b.category_id = c.id
            GROUP BY c.id, c.name, c.description, c.created_at
            ORDER BY c.name ASC
        """)
        rows = cur.fetchall()
        for r in rows:
            r["book_count"] = int(r["book_count"] or 0)
            r["total_copies"] = int(r["total_copies"] or 0)
            r["available_copies"] = int(r["available_copies"] or 0)
        return jsonify(_serialize_rows(rows))
    finally:
        con.close()


@app.route("/categories", methods=["POST"])
@admin_required
def create_category():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    description = (data.get("description") or "").strip() or None

    if len(name) < 2:
        return jsonify({"status": "Category name (min 2 chars) is required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM categories WHERE LOWER(name)=LOWER(%s)", (name,))
        if cur.fetchone():
            return jsonify({"status": "Category already exists"}), 400

        cur.execute(
            "INSERT INTO categories (name, description) VALUES (%s, %s)",
            (name, description),
        )
        con.commit()
        return jsonify({"status": "Category created successfully", "id": cur.lastrowid}), 201
    finally:
        con.close()


@app.route("/categories/<int:category_id>", methods=["PUT"])
@admin_required
def update_category(category_id):
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    description = (data.get("description") or "").strip() or None

    if len(name) < 2:
        return jsonify({"status": "Category name (min 2 chars) is required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM categories WHERE id=%s", (category_id,))
        if not cur.fetchone():
            return jsonify({"status": "Category not found"}), 404

        cur.execute(
            "SELECT id FROM categories WHERE LOWER(name)=LOWER(%s) AND id<>%s",
            (name, category_id),
        )
        if cur.fetchone():
            return jsonify({"status": "Another category with this name already exists"}), 400

        cur.execute(
            "UPDATE categories SET name=%s, description=%s WHERE id=%s",
            (name, description, category_id),
        )
        con.commit()
        return jsonify({"status": "Category updated successfully"})
    finally:
        con.close()


@app.route("/categories/<int:category_id>", methods=["DELETE"])
@admin_required
def delete_category(category_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id, name FROM categories WHERE id=%s", (category_id,))
        cat = cur.fetchone()
        if not cat:
            return jsonify({"status": "Category not found"}), 404
        if cat["name"].lower() == "general":
            return jsonify({"status": "Cannot delete the default General category"}), 400

        cur.execute("SELECT id FROM categories WHERE LOWER(name)='general' LIMIT 1")
        general = cur.fetchone()
        if general:
            cur.execute("UPDATE books SET category_id=%s WHERE category_id=%s", (general["id"], category_id))

        cur.execute("DELETE FROM categories WHERE id=%s", (category_id,))
        con.commit()
        return jsonify({"status": "Category deleted successfully"})
    finally:
        con.close()


@app.route("/books", methods=["GET"])
def get_books():
    q = (request.args.get("q") or "").strip()
    category = (request.args.get("category") or "").strip()
    availability = (request.args.get("availability") or "all").strip()

    sql = """
        SELECT
            b.id,
            b.title,
            b.author,
            b.isbn,
            b.category_id,
            COALESCE(c.name, 'General') AS category,
            b.shelf_location,
            b.description,
            b.copies,
            b.available
        FROM books b
        LEFT JOIN categories c ON c.id = b.category_id
        WHERE 1=1
    """
    params = []

    if q:
        sql += " AND (b.title LIKE %s OR b.author LIKE %s OR COALESCE(b.isbn, '') LIKE %s OR COALESCE(c.name, '') LIKE %s)"
        like_q = f"%{q}%"
        params.extend([like_q, like_q, like_q, like_q])
    if category and category.lower() != "all":
        sql += " AND COALESCE(c.name, 'General') = %s"
        params.append(category)
    if availability == "available":
        sql += " AND b.available > 0"
    elif availability == "unavailable":
        sql += " AND b.available <= 0"

    sql += " ORDER BY b.id DESC"

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(sql, tuple(params))
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/books/search", methods=["GET"])
def search_books():
    return get_books()


@app.route("/books", methods=["POST"])
@admin_required
def add_book():
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    author = (data.get("author") or "").strip()
    isbn = (data.get("isbn") or "").strip() or None
    category_id = data.get("category_id")
    category_name = data.get("category")
    shelf_location = (data.get("shelf_location") or "").strip() or None
    description = (data.get("description") or "").strip() or None

    try:
        copies = int(data.get("copies", 0))
    except (TypeError, ValueError):
        return jsonify({"status": "Copies must be a valid integer"}), 400

    if not title or not author or copies < 1:
        return jsonify({"status": "Title, author, and at least 1 copy are required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        resolved_cat_id = _resolve_category_id(cur, category_id=category_id, category_name=category_name)
        cur.execute(
            """
            INSERT INTO books (title, author, isbn, category_id, shelf_location, description, copies, available)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (title, author, isbn, resolved_cat_id, shelf_location, description, copies, copies),
        )
        con.commit()
        return jsonify({"status": "Book added successfully", "id": cur.lastrowid}), 201
    finally:
        con.close()


@app.route("/books/<int:book_id>", methods=["PUT"])
@admin_required
def update_book(book_id):
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    author = (data.get("author") or "").strip()
    isbn = (data.get("isbn") or "").strip() or None
    category_id = data.get("category_id")
    category_name = data.get("category")
    shelf_location = (data.get("shelf_location") or "").strip() or None
    description = (data.get("description") or "").strip() or None

    try:
        new_copies = int(data.get("copies", 0))
    except (TypeError, ValueError):
        return jsonify({"status": "Copies must be a valid integer"}), 400

    if not title or not author or new_copies < 1:
        return jsonify({"status": "Title, author, and at least 1 copy are required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT copies, available FROM books WHERE id=%s", (book_id,))
        existing = cur.fetchone()
        if not existing:
            return jsonify({"status": "Book not found"}), 404

        issued_count = max(0, existing["copies"] - existing["available"])
        if new_copies < issued_count:
            return jsonify({
                "status": f"Cannot reduce copies below {issued_count} currently issued copies"
            }), 400

        resolved_cat_id = _resolve_category_id(cur, category_id=category_id, category_name=category_name)
        new_available = new_copies - issued_count
        cur.execute(
            """
            UPDATE books
            SET title=%s, author=%s, isbn=%s, category_id=%s, shelf_location=%s,
                description=%s, copies=%s, available=%s
            WHERE id=%s
            """,
            (title, author, isbn, resolved_cat_id, shelf_location, description, new_copies, new_available, book_id),
        )
        con.commit()
        return jsonify({"status": "Book updated successfully"})
    finally:
        con.close()


@app.route("/books/<int:book_id>", methods=["DELETE"])
@admin_required
def delete_book(book_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM books WHERE id=%s", (book_id,))
        if not cur.fetchone():
            return jsonify({"status": "Book not found"}), 404

        cur.execute(
            "SELECT COUNT(*) AS cnt FROM issue_records WHERE book_id=%s AND status='issued'",
            (book_id,),
        )
        if cur.fetchone()["cnt"] > 0:
            return jsonify({"status": "Cannot delete a book with active issued copies"}), 400

        cur.execute("DELETE FROM book_requests WHERE book_id=%s", (book_id,))
        cur.execute("DELETE FROM issue_records WHERE book_id=%s", (book_id,))
        cur.execute("DELETE FROM books WHERE id=%s", (book_id,))
        con.commit()
        return jsonify({"status": "Book deleted successfully"})
    finally:
        con.close()


def _issue_book_for_user(cur, user_id, book_id, due_days=14):
    cur.execute("SELECT id, title, available FROM books WHERE id=%s", (book_id,))
    book = cur.fetchone()
    if not book:
        return None, ("Book not found", 404)
    if book["available"] <= 0:
        return None, ("No available copies remaining for this book", 400)

    cur.execute(
        "SELECT id FROM issue_records WHERE user_id=%s AND book_id=%s AND status='issued'",
        (user_id, book_id),
    )
    if cur.fetchone():
        return None, ("Student already has an active loan for this book", 400)

    due_date = datetime.now() + timedelta(days=due_days)
    cur.execute(
        "INSERT INTO issue_records (user_id, book_id, status, due_date) VALUES (%s, %s, 'issued', %s)",
        (user_id, book_id, due_date),
    )
    issue_id = cur.lastrowid
    cur.execute("UPDATE books SET available = available - 1 WHERE id=%s", (book_id,))
    return issue_id, None


@app.route("/issue", methods=["POST"])
@student_required
def issue_book():
    data = request.get_json(silent=True) or {}
    book_id = data.get("book_id")
    user_id = session.get("user_id")
    if not book_id:
        return jsonify({"status": "Book ID is required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        issue_id, err = _issue_book_for_user(cur, user_id, book_id)
        if err:
            return jsonify({"status": err[0]}), err[1]
        con.commit()
        return jsonify({"status": "Book issued successfully", "issue_id": issue_id})
    finally:
        con.close()


@app.route("/admin/issue", methods=["POST"])
@admin_required
def admin_issue_book():
    data = request.get_json(silent=True) or {}
    user_id = data.get("user_id")
    book_id = data.get("book_id")
    try:
        due_days = max(1, min(90, int(data.get("due_days", 14))))
    except (TypeError, ValueError):
        due_days = 14

    if not user_id or not book_id:
        return jsonify({"status": "Student and book are required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM users WHERE id=%s AND role='student'", (user_id,))
        if not cur.fetchone():
            return jsonify({"status": "Student not found"}), 404

        issue_id, err = _issue_book_for_user(cur, user_id, book_id, due_days=due_days)
        if err:
            return jsonify({"status": err[0]}), err[1]

        cur.execute(
            "UPDATE book_requests SET status='approved' WHERE user_id=%s AND book_id=%s AND status='pending'",
            (user_id, book_id),
        )
        con.commit()
        return jsonify({"status": "Book issued to student successfully", "issue_id": issue_id})
    finally:
        con.close()


@app.route("/return", methods=["POST"])
@login_required
def return_book():
    data = request.get_json(silent=True) or {}
    issue_id = data.get("issue_id")
    user_id = session.get("user_id")
    role = session.get("role")

    if not issue_id:
        return jsonify({"status": "Issue record ID required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        if role == "admin":
            cur.execute("SELECT id, book_id, status FROM issue_records WHERE id=%s", (issue_id,))
        else:
            cur.execute(
                "SELECT id, book_id, status FROM issue_records WHERE id=%s AND user_id=%s",
                (issue_id, user_id),
            )
        record = cur.fetchone()
        if not record:
            return jsonify({"status": "Issue record not found"}), 404
        if record["status"] == "returned":
            return jsonify({"status": "Book already returned"}), 400

        cur.execute(
            "UPDATE issue_records SET status='returned', return_date=NOW() WHERE id=%s",
            (issue_id,),
        )
        cur.execute(
            "UPDATE books SET available = LEAST(copies, available + 1) WHERE id=%s",
            (record["book_id"],),
        )
        _sync_overdue_fines(cur)
        con.commit()
        return jsonify({"status": "Book returned successfully"})
    finally:
        con.close()


@app.route("/student/issued", methods=["GET"])
@student_required
def student_issued_books():
    user_id = session.get("user_id")
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                ir.id AS issue_id,
                b.id AS book_id,
                b.title,
                b.author,
                COALESCE(c.name, 'General') AS category,
                b.isbn,
                ir.status,
                ir.issue_date,
                COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) AS due_date,
                ir.return_date,
                CASE
                    WHEN ir.status='issued' AND COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) < NOW() THEN 1
                    ELSE 0
                END AS is_overdue,
                GREATEST(0, DATEDIFF(NOW(), COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)))) AS days_overdue
            FROM issue_records ir
            JOIN books b ON ir.book_id = b.id
            LEFT JOIN categories c ON c.id = b.category_id
            WHERE ir.user_id=%s
            ORDER BY (ir.status = 'issued') DESC, ir.issue_date DESC
        """, (user_id,))
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/student/requests", methods=["GET"])
@student_required
def student_requests():
    user_id = session.get("user_id")
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                br.id,
                br.book_id,
                b.title,
                b.author,
                COALESCE(c.name, 'General') AS category,
                b.available,
                br.request_date,
                br.status,
                br.note
            FROM book_requests br
            JOIN books b ON br.book_id = b.id
            LEFT JOIN categories c ON c.id = b.category_id
            WHERE br.user_id=%s
            ORDER BY (br.status = 'pending') DESC, br.request_date DESC
        """, (user_id,))
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/student/fines", methods=["GET"])
@student_required
def student_fines():
    user_id = session.get("user_id")
    con = get_connection()
    try:
        cur = con.cursor()
        _sync_overdue_fines(cur)
        con.commit()
        cur.execute("""
            SELECT
                f.id,
                f.issue_id,
                f.days_overdue,
                f.amount,
                f.status,
                f.created_at,
                f.paid_at,
                b.title AS book,
                b.author,
                ir.issue_date,
                COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) AS due_date,
                ir.return_date,
                ir.status AS loan_status
            FROM fines f
            JOIN issue_records ir ON ir.id = f.issue_id
            JOIN books b ON b.id = ir.book_id
            WHERE f.user_id=%s
            ORDER BY (f.status = 'unpaid') DESC, f.created_at DESC
        """, (user_id,))
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/fines", methods=["GET"])
@admin_required
def get_fines():
    con = get_connection()
    try:
        cur = con.cursor()
        _sync_overdue_fines(cur)
        con.commit()
        cur.execute("""
            SELECT
                f.id,
                f.issue_id,
                f.user_id,
                u.full_name AS student_name,
                u.email AS student_email,
                b.title AS book,
                b.author,
                f.days_overdue,
                f.amount,
                f.status,
                f.created_at,
                f.paid_at,
                ir.status AS loan_status,
                COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) AS due_date
            FROM fines f
            JOIN users u ON u.id = f.user_id
            JOIN issue_records ir ON ir.id = f.issue_id
            JOIN books b ON b.id = ir.book_id
            ORDER BY (f.status = 'unpaid') DESC, f.created_at DESC
        """)
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/fines/<int:fine_id>/pay", methods=["POST"])
@admin_required
def mark_fine_paid(fine_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id, status FROM fines WHERE id=%s", (fine_id,))
        fine = cur.fetchone()
        if not fine:
            return jsonify({"status": "Fine record not found"}), 404
        if fine["status"] != "unpaid":
            return jsonify({"status": f"Fine is already {fine['status']}"}), 400

        cur.execute("UPDATE fines SET status='paid', paid_at=NOW() WHERE id=%s", (fine_id,))
        con.commit()
        return jsonify({"status": "Fine marked as paid"})
    finally:
        con.close()


@app.route("/fines/<int:fine_id>/waive", methods=["POST"])
@admin_required
def waive_fine(fine_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id, status FROM fines WHERE id=%s", (fine_id,))
        fine = cur.fetchone()
        if not fine:
            return jsonify({"status": "Fine record not found"}), 404
        if fine["status"] != "unpaid":
            return jsonify({"status": f"Fine is already {fine['status']}"}), 400

        cur.execute("UPDATE fines SET status='waived', paid_at=NOW() WHERE id=%s", (fine_id,))
        con.commit()
        return jsonify({"status": "Fine waived"})
    finally:
        con.close()


@app.route("/students", methods=["GET"])
@admin_required
def get_students():
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                u.id,
                u.full_name,
                u.email,
                u.role,
                u.created_at,
                COUNT(DISTINCT CASE WHEN ir.status='issued' THEN ir.id END) AS active_loans,
                COUNT(DISTINCT ir.id) AS total_loans,
                COUNT(DISTINCT CASE WHEN br.status='pending' THEN br.id END) AS pending_requests,
                COALESCE(SUM(CASE WHEN f.status='unpaid' THEN f.amount ELSE 0 END), 0) AS unpaid_fines
            FROM users u
            LEFT JOIN issue_records ir ON ir.user_id = u.id
            LEFT JOIN book_requests br ON br.user_id = u.id
            LEFT JOIN fines f ON f.user_id = u.id
            WHERE u.role='student'
            GROUP BY u.id, u.full_name, u.email, u.role, u.created_at
            ORDER BY u.id DESC
        """)
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/addStudent", methods=["POST"])
@admin_required
def add_student():
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if len(full_name) < 2:
        return jsonify({"status": "Full name (min 2 chars) is required"}), 400
    if "@" not in email or "." not in email.split("@")[-1]:
        return jsonify({"status": "A valid email address is required"}), 400
    if len(password) < 3:
        return jsonify({"status": "Password must be at least 3 characters"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM users WHERE LOWER(email)=LOWER(%s)", (email,))
        if cur.fetchone():
            return jsonify({"status": "A student with this email already exists"}), 400

        cur.execute(
            "INSERT INTO users (full_name, email, password, role) VALUES (%s, %s, %s, 'student')",
            (full_name, email, generate_password_hash(password)),
        )
        con.commit()
        return jsonify({"status": "Student registered successfully", "id": cur.lastrowid}), 201
    finally:
        con.close()


@app.route("/students/<int:student_id>", methods=["DELETE"])
@admin_required
def delete_student(student_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id FROM users WHERE id=%s AND role='student'", (student_id,))
        if not cur.fetchone():
            return jsonify({"status": "Student not found"}), 404

        cur.execute(
            "SELECT COUNT(*) AS cnt FROM issue_records WHERE user_id=%s AND status='issued'",
            (student_id,),
        )
        if cur.fetchone()["cnt"] > 0:
            return jsonify({"status": "Cannot remove a student with active borrowed books"}), 400

        cur.execute("DELETE FROM users WHERE id=%s", (student_id,))
        con.commit()
        return jsonify({"status": "Student removed successfully"})
    finally:
        con.close()


@app.route("/requestBook", methods=["POST"])
@student_required
def request_book():
    data = request.get_json(silent=True) or {}
    book_id = data.get("book_id")
    note = (data.get("note") or "").strip() or None
    user_id = session.get("user_id")

    if not book_id:
        return jsonify({"status": "Book ID is required"}), 400

    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("SELECT id, title, available FROM books WHERE id=%s", (book_id,))
        book = cur.fetchone()
        if not book:
            return jsonify({"status": "Book not found"}), 404

        cur.execute(
            "SELECT id FROM issue_records WHERE user_id=%s AND book_id=%s AND status='issued'",
            (user_id, book_id),
        )
        if cur.fetchone():
            return jsonify({"status": "You already have this book borrowed"}), 400

        cur.execute(
            "SELECT id FROM book_requests WHERE user_id=%s AND book_id=%s AND status='pending'",
            (user_id, book_id),
        )
        if cur.fetchone():
            return jsonify({"status": "You already have a pending request for this book"}), 400

        cur.execute(
            "INSERT INTO book_requests (user_id, book_id, status, note) VALUES (%s, %s, 'pending', %s)",
            (user_id, book_id, note),
        )
        con.commit()
        return jsonify({"status": f"Request submitted for '{book['title']}'", "id": cur.lastrowid}), 201
    finally:
        con.close()


@app.route("/cancelRequest/<int:request_id>", methods=["POST"])
@student_required
def cancel_request(request_id):
    user_id = session.get("user_id")
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT id FROM book_requests WHERE id=%s AND user_id=%s AND status='pending'",
            (request_id, user_id),
        )
        if not cur.fetchone():
            return jsonify({"status": "Pending request not found"}), 404

        cur.execute("DELETE FROM book_requests WHERE id=%s", (request_id,))
        con.commit()
        return jsonify({"status": "Request cancelled"})
    finally:
        con.close()


@app.route("/bookRequests", methods=["GET"])
@admin_required
def get_book_requests():
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                br.id,
                br.user_id,
                br.book_id,
                u.full_name AS student_name,
                u.email AS student_email,
                b.title AS book,
                b.author,
                b.available,
                br.request_date,
                br.status,
                br.note
            FROM book_requests br
            JOIN users u ON u.id = br.user_id
            JOIN books b ON b.id = br.book_id
            ORDER BY (br.status = 'pending') DESC, br.request_date DESC
        """)
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


@app.route("/approveRequest/<int:request_id>", methods=["POST"])
@admin_required
def approve_request(request_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT book_id, user_id FROM book_requests WHERE id=%s AND status='pending'",
            (request_id,),
        )
        req = cur.fetchone()
        if not req:
            return jsonify({"status": "Request not found or already processed"}), 404

        issue_id, err = _issue_book_for_user(cur, req["user_id"], req["book_id"])
        if err:
            return jsonify({"status": err[0]}), err[1]

        cur.execute("UPDATE book_requests SET status='approved' WHERE id=%s", (request_id,))
        con.commit()
        return jsonify({"status": "Request approved and book issued", "issue_id": issue_id})
    finally:
        con.close()


@app.route("/rejectRequest/<int:request_id>", methods=["POST"])
@admin_required
def reject_request(request_id):
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute(
            "SELECT id FROM book_requests WHERE id=%s AND status='pending'",
            (request_id,),
        )
        if not cur.fetchone():
            return jsonify({"status": "Request not found or already processed"}), 404

        cur.execute("UPDATE book_requests SET status='rejected' WHERE id=%s", (request_id,))
        con.commit()
        return jsonify({"status": "Request rejected"})
    finally:
        con.close()


@app.route("/issueReport", methods=["GET"])
@admin_required
def issue_report():
    con = get_connection()
    try:
        cur = con.cursor()
        cur.execute("""
            SELECT
                ir.id,
                ir.user_id,
                ir.book_id,
                u.full_name AS student_name,
                u.email AS student_email,
                b.title AS book,
                b.author,
                ir.issue_date,
                COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) AS due_date,
                ir.return_date,
                ir.status,
                CASE
                    WHEN ir.status='issued' AND COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)) < NOW() THEN 1
                    ELSE 0
                END AS is_overdue,
                GREATEST(0, DATEDIFF(NOW(), COALESCE(ir.due_date, DATE_ADD(ir.issue_date, INTERVAL 14 DAY)))) AS days_overdue
            FROM issue_records ir
            JOIN users u ON u.id = ir.user_id
            JOIN books b ON b.id = ir.book_id
            ORDER BY (ir.status = 'issued') DESC, ir.issue_date DESC
        """)
        return jsonify(_serialize_rows(cur.fetchall()))
    finally:
        con.close()


if __name__ == "__main__":
    app.run(debug=True)

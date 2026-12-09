# 📚 Library Management System

A web-based Library Management System built with **Python, Flask, MySQL (PyMySQL), HTML5, CSS3, and Vanilla JavaScript**.

## 🛠️ Tech Stack

- **Backend**: Python 3.x, Flask, Werkzeug password hashing
- **Database**: MySQL (`PyMySQL`) with automatic schema initialization and migrations (`init_db` in `db.py`)
- **Frontend**: HTML5, CSS3 (blue-and-white theme), Vanilla JavaScript
- **Icons**: External Lucide SVG icon files stored locally in `icons/`

## 🗄️ Database Schema (6 Tables)

- **`users`**: Student and admin accounts (`id`, `full_name`, `email`, `password`, `role`, `created_at`).
- **`categories`**: Managed book categories (`id`, `name`, `description`, `created_at`), seeded with default subject categories.
- **`books`**: Catalog inventory linked to `categories` (`id`, `title`, `author`, `isbn`, `category_id`, `shelf_location`, `description`, `copies`, `available`).
- **`book_requests`**: Student borrow requests (`id`, `user_id`, `book_id`, `request_date`, `status`, `note`) with `ON DELETE CASCADE`.
- **`issue_records`**: Active loans and return history (`id`, `user_id`, `book_id`, `issue_date`, `due_date`, `return_date`, `status`) with `ON DELETE CASCADE`.
- **`fines`**: Overdue fine records automatically calculated at \$2.00/day (`id`, `issue_id`, `user_id`, `days_overdue`, `amount`, `status`, `created_at`, `paid_at`) with `ON DELETE CASCADE`.

## 🚀 Features

### Authentication
- **Email Sign In**: Sign in with email address, password, and portal selection (`Student Member` or `Librarian / Admin`).
- **Account Registration**: Create student or admin accounts using full name, email address, and password.

### Librarian / Admin Portal
- **Overview Dashboard**: Live KPI cards, pending request queue, collection breakdown by category, and active/overdue loan tracking.
- **Book Catalog**: Add, edit, search, filter, and delete books with category selection, ISBN, shelf location, description, and live copy availability.
- **Categories**: Create, edit, search, and delete managed subject categories.
- **Book Requests**: Approve or reject student borrow requests with stock validation.
- **Circulation & Loans**: Issue books directly to students with configurable loan periods (default 14 days), track overdue loans, and mark returns.
- **Fines & Dues**: Automatic overdue fine calculation with **Mark Paid** and **Waive** actions.
- **Members**: Register students using full name and email, view active loans and unpaid fine balances, and remove inactive members.

### Student Member Portal
- **My Dashboard**: Active loans, due dates, unpaid fine summary, pending requests, and available catalog picks.
- **Browse Catalog**: Search by title, author, or ISBN, filter by category and availability, switch between Card Grid and Table views, inspect book details, and submit borrow requests.
- **My Loans & History**: Track due dates, return borrowed books, and review completed return history.
- **My Requests**: Track approval status or cancel pending requests.
- **My Fines**: View overdue fine balances and settlement history.

## 📸 Screenshots

### Sign In
![Sign In](Screenshot/Screenshot%202026-12-09%20144433.png)

### Student Portal — My Dashboard
![Student Dashboard](Screenshot/Screenshot%202026-12-09%20144450.png)

### Librarian Portal — Book Catalog
![Librarian Book Catalog](Screenshot/Screenshot%202026-12-09%20144522.png)

### Librarian Portal — Library Members
![Librarian Library Members](Screenshot/Screenshot%202026-12-09%20144528.png)

## 📁 Project Structure

```text
Library Management System/
├── app.py          # Flask application, session auth, and REST API routes
├── db.py           # MySQL connection and schema initialization/migrations
├── index.html      # Single-page UI layout and modals
├── style.css       # Blue-and-white theme, responsive layout, and icon masking
├── script.js       # Client-side state, API integration, and UI rendering
├── icons/          # External Lucide SVG icon files
├── Screenshot/     # Application UI screenshots
└── README.md       # Project documentation
```

## ▶️ Running Locally

1. Ensure MySQL is running and the `library_db` database exists (credentials configured in `db.py`).
2. Install Python dependencies:
   ```bash
   pip install flask pymysql
   ```
3. Start the Flask server:
   ```bash
   python app.py
   ```
4. Open `http://127.0.0.1:5000` in your browser.

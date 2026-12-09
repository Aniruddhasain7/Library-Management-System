import pymysql


def get_connection():
    return pymysql.connect(
        host='localhost',
        user='root',
        password='root',
        database='library_db',
        cursorclass=pymysql.cursors.DictCursor
    )


def _column_exists(cur, table_name, column_name):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND COLUMN_NAME = %s
        """,
        (table_name, column_name),
    )
    row = cur.fetchone()
    return row and row['cnt'] > 0


def _fk_exists(cur, table_name, column_name, ref_table):
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND COLUMN_NAME = %s
          AND REFERENCED_TABLE_NAME = %s
        """,
        (table_name, column_name, ref_table),
    )
    row = cur.fetchone()
    return row and row['cnt'] > 0


def init_db():
    con = get_connection()
    try:
        cur = con.cursor()

        cur.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                full_name VARCHAR(120) NOT NULL,
                email VARCHAR(120) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                role ENUM('admin', 'student') NOT NULL DEFAULT 'student',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS categories (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(80) NOT NULL UNIQUE,
                description VARCHAR(255) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS books (
                id INT AUTO_INCREMENT PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                author VARCHAR(255) NOT NULL,
                isbn VARCHAR(32) NULL,
                category_id INT NULL,
                shelf_location VARCHAR(40) NULL,
                description TEXT NULL,
                copies INT NOT NULL DEFAULT 1,
                available INT NOT NULL DEFAULT 1,
                CONSTRAINT fk_books_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
            )
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS book_requests (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                book_id INT NOT NULL,
                request_date DATETIME DEFAULT CURRENT_TIMESTAMP,
                status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
                note VARCHAR(255) NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
            )
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS issue_records (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                book_id INT NOT NULL,
                issue_date DATETIME DEFAULT CURRENT_TIMESTAMP,
                due_date DATETIME NULL,
                return_date DATETIME NULL,
                status ENUM('issued', 'returned') DEFAULT 'issued',
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
            )
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS fines (
                id INT AUTO_INCREMENT PRIMARY KEY,
                issue_id INT NOT NULL UNIQUE,
                user_id INT NOT NULL,
                days_overdue INT NOT NULL DEFAULT 0,
                amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                status ENUM('unpaid', 'paid', 'waived') NOT NULL DEFAULT 'unpaid',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                paid_at DATETIME NULL,
                CONSTRAINT fk_fines_issue FOREIGN KEY (issue_id) REFERENCES issue_records(id) ON DELETE CASCADE,
                CONSTRAINT fk_fines_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        """)

        if _column_exists(cur, 'users', 'username'):
            cur.execute("""
                UPDATE users
                SET full_name = COALESCE(NULLIF(TRIM(full_name), ''), username),
                    email = COALESCE(NULLIF(TRIM(email), ''), CONCAT(username, '@library.local'))
            """)
            cur.execute("ALTER TABLE users DROP COLUMN username")

        cur.execute("ALTER TABLE users MODIFY COLUMN full_name VARCHAR(120) NOT NULL")
        cur.execute("ALTER TABLE users MODIFY COLUMN email VARCHAR(120) NOT NULL")
        cur.execute("SHOW INDEX FROM users WHERE Column_name = 'email' AND Non_unique = 0")
        if not cur.fetchone():
            cur.execute("ALTER TABLE users ADD UNIQUE INDEX idx_users_email (email)")

        default_categories = [
            ('General', 'General reading and unclassified titles'),
            ('Mathematics', 'Algebra, calculus, statistics, and pure math'),
            ('Science', 'Physics, chemistry, biology, and natural sciences'),
            ('Computer Science', 'Programming, algorithms, and software systems'),
            ('Literature', 'Fiction, poetry, essays, and language studies'),
            ('History', 'World history, civilizations, and biographies'),
            ('Reference', 'Dictionaries, encyclopedias, and handbooks'),
        ]
        for cat_name, cat_desc in default_categories:
            cur.execute(
                "INSERT IGNORE INTO categories (name, description) VALUES (%s, %s)",
                (cat_name, cat_desc),
            )

        if not _column_exists(cur, 'books', 'category_id'):
            cur.execute("ALTER TABLE books ADD COLUMN category_id INT NULL AFTER isbn")

        if _column_exists(cur, 'books', 'category'):
            cur.execute("""
                INSERT IGNORE INTO categories (name)
                SELECT DISTINCT COALESCE(NULLIF(TRIM(category), ''), 'General')
                FROM books
            """)
            cur.execute("""
                UPDATE books b
                JOIN categories c ON c.name = COALESCE(NULLIF(TRIM(b.category), ''), 'General')
                SET b.category_id = c.id
                WHERE b.category_id IS NULL
            """)
            cur.execute("ALTER TABLE books DROP COLUMN category")

        if not _fk_exists(cur, 'books', 'category_id', 'categories'):
            cur.execute("""
                ALTER TABLE books
                ADD CONSTRAINT fk_books_category
                FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
            """)

        cur.execute("""
            UPDATE books b
            JOIN categories c ON c.name = 'General'
            SET b.category_id = c.id
            WHERE b.category_id IS NULL
        """)

        cur.execute("""
            UPDATE issue_records
            SET due_date = DATE_ADD(issue_date, INTERVAL 14 DAY)
            WHERE due_date IS NULL AND issue_date IS NOT NULL
        """)

        con.commit()
    finally:
        con.close()

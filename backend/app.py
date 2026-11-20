from werkzeug.security import generate_password_hash, check_password_hash
from database import get_connection
import os
from dotenv import load_dotenv
import datetime
import jwt
import mysql.connector
from flask_cors import CORS
from flask import Flask, request, jsonify
from functools import wraps


load_dotenv()

app = Flask(__name__)
CORS(app)

app.config["SECRET_KEY"] = os.getenv("SECRET_KEY")

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
ENTRY_TYPES = ["SUBJECT", "LAB", "INTERVAL", "LUNCH", "LIBRARY", "SPORTS"]
DAY_START = 9 * 60    # 9:00 am in minutes
DAY_END = 16 * 60     # 4:00 pm in minutes


# ---------------------------------------------------------------
# JWT Authentication
# ---------------------------------------------------------------
def token_required(f):

    @wraps(f)
    def decorated(*args, **kwargs):

        auth_header = request.headers.get("Authorization")

        if not auth_header:
            return jsonify({"message": "Token is missing!"}), 401

        parts = auth_header.split()

        if len(parts) != 2 or parts[0] != "Bearer":
            return jsonify({"message": "Invalid token format!"}), 401

        token = parts[1]

        try:
            data = jwt.decode(
                token,
                app.config["SECRET_KEY"],
                algorithms=["HS256"]
            )

            current_user_id = data["user_id"]

        except jwt.ExpiredSignatureError:
            return jsonify({"message": "Token has expired!"}), 401

        except jwt.InvalidTokenError:
            return jsonify({"message": "Token is invalid!"}), 401

        return f(current_user_id, *args, **kwargs)

    return decorated


# ---------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------
def run_query(sql, params=None, fetch="all", commit=False):
    """Opens a connection, runs one query, closes the connection.
    fetch = "all" (list of rows) or "one" (single row).
    commit = True for INSERT / UPDATE / DELETE, returns (last_id, rows_changed)."""
    conn = get_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(sql, params or ())
        if commit:
            conn.commit()
            return cursor.lastrowid, cursor.rowcount
        if fetch == "one":
            return cursor.fetchone()
        return cursor.fetchall()
    finally:
        cursor.close()
        conn.close()


def clean(value):
    """Removes extra spaces. None becomes an empty string."""
    return str(value).strip() if value is not None else ""


def parse_semester(value):
    """Returns 1 to 8 as a number, or None if the value is wrong."""
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if 1 <= number <= 8 else None


def to_minutes(value):
    """'09:30' -> 570. Returns None if the format is wrong."""
    try:
        hours, minutes = str(value).split(":")[:2]
        hours, minutes = int(hours), int(minutes)
        if 0 <= hours <= 23 and 0 <= minutes <= 59:
            return hours * 60 + minutes
    except (ValueError, TypeError):
        pass
    return None


def format_minutes(value):
    """570 -> '09:30'."""
    return str(value // 60).zfill(2) + ":" + str(value % 60).zfill(2)


def lab_end_minutes(start_min, break_list):
    """The end time that gives a lab exactly 3 hours of lab time.
    An interval or lunch inside the lab is not counted as lab time."""
    end = start_min + 180
    for _ in range(5):
        extra = sum(be - bs for _, bs, be in break_list if start_min < bs < end)
        end = start_min + 180 + extra
    return end


# Find a row, or create it when the principal types a new name
def find_batch(branch, semester, section):
    row = run_query(
        "SELECT batch_id FROM batches WHERE branch = %s AND semester = %s AND section = %s",
        (branch, semester, section), fetch="one"
    )
    return row["batch_id"] if row else None


def get_or_create_batch(branch, semester, section):
    found = find_batch(branch, semester, section)
    if found:
        return found
    new_id, _ = run_query(
        "INSERT INTO batches (branch, semester, section) VALUES (%s, %s, %s)",
        (branch, semester, section), commit=True
    )
    return new_id


def find_teacher(name):
    row = run_query("SELECT teacher_id FROM teachers WHERE name = %s", (name,), fetch="one")
    return row["teacher_id"] if row else None


def get_or_create_teacher(name):
    found = find_teacher(name)
    if found:
        return found
    new_id, _ = run_query("INSERT INTO teachers (name) VALUES (%s)", (name,), commit=True)
    return new_id


def get_or_create_subject(name, branch, semester):
    row = run_query(
        "SELECT subject_id FROM subjects WHERE subject_name = %s AND branch = %s AND semester = %s",
        (name, branch, semester), fetch="one"
    )
    if row:
        return row["subject_id"]
    new_id, _ = run_query(
        "INSERT INTO subjects (subject_name, branch, semester) VALUES (%s, %s, %s)",
        (name, branch, semester), commit=True
    )
    return new_id


def bad_request(message, code=400):
    return jsonify({"message": message}), code


# ---------------------------------------------------------------
# Home, Register, Login
# ---------------------------------------------------------------
@app.route("/")
def home():
    return jsonify({"message": "College Timetable Backend Running Successfully"})


@app.route("/register", methods=["POST"])
def register():

    data = request.get_json(silent=True)

    if not data:
        return bad_request("JSON data is required")

    username = clean(data.get("username"))
    email = clean(data.get("email"))
    password = data.get("password")

    if not username or not email or not password:
        return bad_request("username, email and password are required")

    try:
        run_query(
            "INSERT INTO users (username, email, password) VALUES (%s, %s, %s)",
            (username, email, generate_password_hash(password)),
            commit=True
        )
        return jsonify({"message": "User registered successfully!"}), 201

    except mysql.connector.IntegrityError:
        return bad_request("Username or email already exists", 409)

    except Exception as e:
        print("Register error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True)

    if not data:
        return bad_request("JSON data is required")

    email = clean(data.get("email"))
    password = data.get("password")

    if not email or not password:
        return bad_request("email and password are required")

    try:
        user = run_query("SELECT * FROM users WHERE email = %s", (email,), fetch="one")
    except Exception as e:
        print("Login error:", e)
        return bad_request("Something went wrong", 500)

    if user and check_password_hash(user["password"], password):

        token = jwt.encode(
            {
                "user_id": user["id"],
                "exp": datetime.datetime.now(datetime.timezone.utc)
                + datetime.timedelta(hours=48)
            },
            app.config["SECRET_KEY"],
            algorithm="HS256"
        )

        return jsonify({
            "message": "Login successful!",
            "username": user["username"],
            "token": token
        })

    return bad_request("Invalid email or password", 401)


# ---------------------------------------------------------------
# Options for the suggestion lists (branches, sections)
# ---------------------------------------------------------------
@app.route("/options", methods=["GET"])
@token_required
def get_options(current_user_id):
    try:
        batches = run_query(
            """
            SELECT b.batch_id, b.branch, b.semester, b.section,
                   COUNT(t.timetable_id) AS entries
            FROM batches b
            LEFT JOIN timetable t ON t.batch_id = b.batch_id
            GROUP BY b.batch_id
            ORDER BY entries DESC, b.branch, b.semester, b.section
            """
        )
        return jsonify({"batches": batches})
    except Exception as e:
        print("Options error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/rooms", methods=["GET"])
@token_required
def get_rooms(current_user_id):
    try:
        return jsonify(run_query(
            "SELECT room_id, room_number, room_type FROM rooms ORDER BY room_number"
        ))
    except Exception as e:
        print("Rooms error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Subjects (list, rename, delete)
# ---------------------------------------------------------------
@app.route("/subjects", methods=["GET"])
@token_required
def get_subjects(current_user_id):
    try:
        return jsonify(run_query(
            "SELECT subject_id, subject_name, branch, semester FROM subjects "
            "ORDER BY branch, semester, subject_name"
        ))
    except Exception as e:
        print("Get subjects error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/subjects/<int:subject_id>", methods=["PUT"])
@token_required
def rename_subject(current_user_id, subject_id):

    data = request.get_json(silent=True)
    name = clean(data.get("name")) if data else ""

    if not name:
        return bad_request("Subject name is required")

    try:
        if not run_query(
            "SELECT subject_id FROM subjects WHERE subject_id = %s", (subject_id,), fetch="one"
        ):
            return bad_request("Subject not found!", 404)

        run_query(
            "UPDATE subjects SET subject_name = %s WHERE subject_id = %s",
            (name, subject_id), commit=True
        )
        return jsonify({"message": "Subject renamed!"})

    except mysql.connector.IntegrityError:
        return bad_request("A subject with this name already exists in this branch and semester", 409)

    except Exception as e:
        print("Rename subject error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/subjects/<int:subject_id>", methods=["DELETE"])
@token_required
def delete_subject(current_user_id, subject_id):
    try:
        _, changed = run_query(
            "DELETE FROM subjects WHERE subject_id = %s", (subject_id,), commit=True
        )

        if changed == 0:
            return bad_request("Subject not found!", 404)

        return jsonify({"message": "Subject deleted!"})

    except mysql.connector.IntegrityError:
        return bad_request("This subject is used in the timetable. Remove those entries first.", 409)

    except Exception as e:
        print("Delete subject error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Teachers (list, add, edit, delete)
# ---------------------------------------------------------------
@app.route("/teachers", methods=["GET"])
@token_required
def get_teachers(current_user_id):
    try:
        rows = run_query(
            """
            SELECT t.teacher_id, t.name, t.mobile, t.email,
                   s.subject_id, s.subject_name, s.branch, s.semester
            FROM teachers t
            LEFT JOIN teacher_subject ts ON ts.teacher_id = t.teacher_id
            LEFT JOIN subjects s ON s.subject_id = ts.subject_id
            ORDER BY t.name, s.branch, s.semester, s.subject_name
            """
        )

        teachers = {}

        for row in rows:
            teacher = teachers.setdefault(row["teacher_id"], {
                "teacher_id": row["teacher_id"],
                "name": row["name"],
                "mobile": row["mobile"],
                "email": row["email"],
                "subjects": []
            })

            if row["subject_id"]:
                teacher["subjects"].append({
                    "subject_id": row["subject_id"],
                    "subject_name": row["subject_name"],
                    "branch": row["branch"],
                    "semester": row["semester"]
                })

        return jsonify(list(teachers.values()))

    except Exception as e:
        print("Get teachers error:", e)
        return bad_request("Something went wrong", 500)


def save_teacher(data, teacher_id=None):
    """Shared by add (POST) and edit (PUT)."""

    if not data:
        return bad_request("JSON data is required")

    name = clean(data.get("name"))
    mobile = clean(data.get("mobile")) or None
    email = clean(data.get("email")) or None
    subjects = data.get("subjects") or []

    if not name:
        return bad_request("Teacher name is required")

    if not isinstance(subjects, list):
        return bad_request("subjects must be a list")

    cleaned = []

    for item in subjects:
        if not isinstance(item, dict):
            return bad_request("Each subject needs a name, a branch and a semester")

        s_name = clean(item.get("name"))
        s_branch = clean(item.get("branch"))
        s_semester = parse_semester(item.get("semester"))

        if not s_name or not s_branch or s_semester is None:
            return bad_request("Each subject needs a name, a branch and a semester (1 to 8)")

        cleaned.append((s_name, s_branch, s_semester))

    is_new = teacher_id is None

    try:
        if is_new:
            teacher_id, _ = run_query(
                "INSERT INTO teachers (name, mobile, email) VALUES (%s, %s, %s)",
                (name, mobile, email), commit=True
            )
        else:
            if not run_query(
                "SELECT teacher_id FROM teachers WHERE teacher_id = %s", (teacher_id,), fetch="one"
            ):
                return bad_request("Teacher not found!", 404)

            run_query(
                "UPDATE teachers SET name = %s, mobile = %s, email = %s WHERE teacher_id = %s",
                (name, mobile, email, teacher_id), commit=True
            )
            run_query("DELETE FROM teacher_subject WHERE teacher_id = %s", (teacher_id,), commit=True)

        for s_name, s_branch, s_semester in cleaned:
            subject_id = get_or_create_subject(s_name, s_branch, s_semester)
            run_query(
                "INSERT IGNORE INTO teacher_subject (teacher_id, subject_id) VALUES (%s, %s)",
                (teacher_id, subject_id), commit=True
            )

        message = "Teacher added!" if is_new else "Teacher updated!"
        return jsonify({"message": message, "teacher_id": teacher_id}), (201 if is_new else 200)

    except mysql.connector.IntegrityError:
        return bad_request("This email already exists", 409)

    except Exception as e:
        print("Save teacher error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/teachers", methods=["POST"])
@token_required
def add_teacher(current_user_id):
    return save_teacher(request.get_json(silent=True))


@app.route("/teachers/<int:teacher_id>", methods=["PUT"])
@token_required
def edit_teacher(current_user_id, teacher_id):
    return save_teacher(request.get_json(silent=True), teacher_id)


@app.route("/teachers/<int:teacher_id>", methods=["DELETE"])
@token_required
def delete_teacher(current_user_id, teacher_id):
    try:
        _, changed = run_query(
            "DELETE FROM teachers WHERE teacher_id = %s", (teacher_id,), commit=True
        )

        if changed == 0:
            return bad_request("Teacher not found!", 404)

        return jsonify({"message": "Teacher deleted!"})

    except mysql.connector.IntegrityError:
        return bad_request("This teacher is used in the timetable. Remove those entries first.", 409)

    except Exception as e:
        print("Delete teacher error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Students (list, add, edit, delete)
# ---------------------------------------------------------------
@app.route("/students", methods=["GET"])
@token_required
def get_students(current_user_id):

    branch = clean(request.args.get("branch"))

    sql = """
        SELECT s.student_id, s.name, s.roll_number, s.department,
               b.branch, b.semester, b.section
        FROM students s
        JOIN batches b ON b.batch_id = s.batch_id
    """
    params = ()

    if branch:
        sql += " WHERE b.branch = %s"
        params = (branch,)

    sql += " ORDER BY b.branch, b.semester, b.section, s.roll_number"

    try:
        return jsonify(run_query(sql, params))
    except Exception as e:
        print("Get students error:", e)
        return bad_request("Something went wrong", 500)


def save_student(data, student_id=None):
    """Shared by add (POST) and edit (PUT)."""

    if not data:
        return bad_request("JSON data is required")

    name = clean(data.get("name"))
    roll_number = clean(data.get("roll_number"))
    department = clean(data.get("department"))
    branch = clean(data.get("branch"))
    semester = parse_semester(data.get("semester"))
    section = clean(data.get("section"))

    if not name or not roll_number or not department or not branch or not section:
        return bad_request("name, roll_number, department, branch and section are required")

    if semester is None:
        return bad_request("Semester must be 1 to 8")

    is_new = student_id is None

    try:
        batch_id = get_or_create_batch(branch, semester, section)

        if is_new:
            new_id, _ = run_query(
                "INSERT INTO students (name, roll_number, department, batch_id) VALUES (%s, %s, %s, %s)",
                (name, roll_number, department, batch_id), commit=True
            )
            return jsonify({"message": "Student added!", "student_id": new_id}), 201

        if not run_query(
            "SELECT student_id FROM students WHERE student_id = %s", (student_id,), fetch="one"
        ):
            return bad_request("Student not found!", 404)

        run_query(
            "UPDATE students SET name = %s, roll_number = %s, department = %s, batch_id = %s WHERE student_id = %s",
            (name, roll_number, department, batch_id, student_id), commit=True
        )
        return jsonify({"message": "Student updated!"})

    except mysql.connector.IntegrityError:
        return bad_request("This roll number already exists", 409)

    except Exception as e:
        print("Save student error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/students", methods=["POST"])
@token_required
def add_student(current_user_id):
    return save_student(request.get_json(silent=True))


@app.route("/students/<int:student_id>", methods=["PUT"])
@token_required
def edit_student(current_user_id, student_id):
    return save_student(request.get_json(silent=True), student_id)


@app.route("/students/<int:student_id>", methods=["DELETE"])
@token_required
def delete_student(current_user_id, student_id):
    try:
        _, changed = run_query(
            "DELETE FROM students WHERE student_id = %s", (student_id,), commit=True
        )

        if changed == 0:
            return bad_request("Student not found!", 404)

        return jsonify({"message": "Student deleted!"})

    except Exception as e:
        print("Delete student error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Break times: interval and lunch are common for every day and every branch
# ---------------------------------------------------------------
def get_breaks():
    return run_query(
        "SELECT break_type, TIME_FORMAT(start_time, '%H:%i') AS start_time, "
        "TIME_FORMAT(end_time, '%H:%i') AS end_time FROM breaks ORDER BY start_time"
    )


@app.route("/breaks", methods=["GET"])
@token_required
def list_breaks(current_user_id):
    try:
        return jsonify(get_breaks())
    except Exception as e:
        print("Get breaks error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/breaks/<break_type>", methods=["PUT"])
@token_required
def set_break(current_user_id, break_type):

    break_type = break_type.upper()

    if break_type not in ("INTERVAL", "LUNCH"):
        return bad_request("Break type must be INTERVAL or LUNCH")

    data = request.get_json(silent=True)

    if not data:
        return bad_request("JSON data is required")

    start_time = data.get("start_time")
    end_time = data.get("end_time")

    start_min = to_minutes(start_time)
    end_min = to_minutes(end_time)

    if start_min is None or end_min is None:
        return bad_request("Time must be in HH:MM format, like 13:00")

    if start_min < DAY_START or end_min > DAY_END or start_min >= end_min:
        return bad_request("Time must be between 09:00 and 16:00, and start must be before end")

    other = "LUNCH" if break_type == "INTERVAL" else "INTERVAL"

    try:
        if run_query(
            "SELECT break_type FROM breaks WHERE break_type = %s AND start_time < %s AND end_time > %s",
            (other, end_time, start_time), fetch="one"
        ):
            return bad_request("Interval and lunch cannot overlap each other", 409)

        if run_query(
            "SELECT timetable_id FROM timetable "
            "WHERE entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s "
            "AND NOT (entry_type = 'LAB' AND start_time < %s AND end_time > %s) LIMIT 1",
            (end_time, start_time, start_time, end_time), fetch="one"
        ):
            return bad_request("Some classes already use this time. Move or remove them first.", 409)

        run_query(
            "REPLACE INTO breaks (break_type, start_time, end_time) VALUES (%s, %s, %s)",
            (break_type, start_time, end_time), commit=True
        )

        return jsonify({"message": break_type.capitalize() + " time saved for every day and every branch!"})

    except Exception as e:
        print("Set break error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/breaks/<break_type>", methods=["DELETE"])
@token_required
def clear_break(current_user_id, break_type):

    break_type = break_type.upper()

    try:
        run_query("DELETE FROM breaks WHERE break_type = %s", (break_type,), commit=True)
        return jsonify({"message": "Break time cleared"})
    except Exception as e:
        print("Clear break error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Timetable (view, add, edit, delete)
# ---------------------------------------------------------------
@app.route("/timetable", methods=["GET"])
@token_required
def get_timetable(current_user_id):

    branch = clean(request.args.get("branch"))
    semester = parse_semester(request.args.get("semester"))
    section = clean(request.args.get("section"))

    if not branch or not section or semester is None:
        return jsonify([])

    try:
        batch_id = find_batch(branch, semester, section)
        rows = []

        if batch_id:
            rows = run_query(
                """
                SELECT t.timetable_id, t.day,
                       TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
                       TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
                       t.entry_type, t.room_id,
                       s.subject_name, te.name AS teacher_name, r.room_number
                FROM timetable t
                LEFT JOIN subjects s ON s.subject_id = t.subject_id
                LEFT JOIN teachers te ON te.teacher_id = t.teacher_id
                LEFT JOIN rooms r ON r.room_id = t.room_id
                WHERE t.batch_id = %s AND t.entry_type NOT IN ('INTERVAL', 'LUNCH')
                """,
                (batch_id,)
            )

        for row in rows:
            row["is_break"] = False

        # Add the common interval and lunch to every day
        for brk in get_breaks():
            for d in DAYS:
                rows.append({
                    "timetable_id": None,
                    "day": d,
                    "start_time": brk["start_time"],
                    "end_time": brk["end_time"],
                    "entry_type": brk["break_type"],
                    "room_id": None,
                    "subject_name": None,
                    "teacher_name": None,
                    "room_number": None,
                    "is_break": True
                })

        rows.sort(key=lambda r: (DAYS.index(r["day"]), r["start_time"]))

        return jsonify(rows)

    except Exception as e:
        print("Get timetable error:", e)
        return bad_request("Something went wrong", 500)


def save_entry(data, user_id, entry_id=None):
    """Shared by add (POST) and edit (PUT). Checks every rule, then saves.
    When adding, "days" can hold several days, for example all of Monday to Saturday."""

    if not data:
        return bad_request("JSON data is required")

    branch = clean(data.get("branch"))
    semester = parse_semester(data.get("semester"))
    section = clean(data.get("section"))
    start_time = data.get("start_time")
    end_time = data.get("end_time")
    entry_type = data.get("entry_type")
    subject_name = clean(data.get("subject_name"))
    teacher_name = clean(data.get("teacher_name"))
    room_id = data.get("room_id") or None

    days = data.get("days")
    if not days:
        days = [data.get("day")]

    # 1. Basic checks
    if not branch or not section or semester is None:
        return bad_request("Enter a branch, a section and choose a semester (1 to 8)")

    if not isinstance(days, list) or len(days) == 0:
        return bad_request("Choose at least one day")

    days = list(dict.fromkeys(days))

    for d in days:
        if d not in DAYS:
            return bad_request("Day must be Monday to Saturday")

    if entry_id is not None and len(days) != 1:
        return bad_request("Edit one day at a time")

    if entry_type in ("INTERVAL", "LUNCH"):
        return bad_request("Interval and lunch are common for everyone. Set them in the break times box.")

    if entry_type not in ENTRY_TYPES:
        return bad_request("entry_type must be one of: SUBJECT, LAB, LIBRARY, SPORTS")

    start_min = to_minutes(start_time)
    end_min = to_minutes(end_time)

    if start_min is None or end_min is None:
        return bad_request("Time must be in HH:MM format, like 09:00")

    if start_min < DAY_START or end_min > DAY_END or start_min >= end_min:
        return bad_request("Time must be between 09:00 and 16:00, and start must be before end")

    needs_details = entry_type in ("SUBJECT", "LAB")

    if needs_details:
        if not subject_name or not teacher_name or not room_id:
            return bad_request("Enter a subject and a teacher, and choose a room")
    else:
        subject_name = teacher_name = ""
        room_id = None

    try:
        # 2. Room must exist and match the type
        if needs_details:
            room = run_query(
                "SELECT room_type FROM rooms WHERE room_id = %s", (room_id,), fetch="one"
            )
            if not room:
                return bad_request("Room not found", 404)

            wanted_room = "LAB" if entry_type == "LAB" else "CLASSROOM"
            if room["room_type"] != wanted_room:
                return bad_request("Use a " + wanted_room + " room for this entry")

        # 3. Interval and lunch. A lab may have them inside it, other entries may not overlap them.
        break_list = [
            (b["break_type"], to_minutes(b["start_time"]), to_minutes(b["end_time"]))
            for b in get_breaks()
        ]
        overlapping = [(t, bs, be) for (t, bs, be) in break_list if bs < end_min and be > start_min]

        if entry_type == "LAB":
            for t, bs, be in overlapping:
                if bs <= start_min or be >= end_min:
                    return bad_request(
                        "A lab cannot start or end in the middle of the " + t.lower() +
                        ". Start it before the " + t.lower() + " and end it after it.", 409
                    )

            lab_minutes = (end_min - start_min) - sum(be - bs for _, bs, be in overlapping)

            if lab_minutes != 180:
                suggested = lab_end_minutes(start_min, break_list)
                return bad_request(
                    "A lab needs exactly 3 hours of lab time, not counting the interval inside it. "
                    "For this start time the lab should end at " + format_minutes(suggested)
                )

        elif overlapping:
            t, bs, be = overlapping[0]
            return bad_request(
                "This time overlaps the " + t.lower() + " break (" +
                format_minutes(bs) + " to " + format_minutes(be) + ")", 409
            )

        # 4. No clashes. Names that do not exist yet cannot clash.
        batch_id = find_batch(branch, semester, section)
        teacher_id = find_teacher(teacher_name) if teacher_name else None

        def clash(column, value, day):
            """Returns the entry that is already using this time, or None."""
            sql = (
                "SELECT t.entry_type, sub.subject_name, "
                "TIME_FORMAT(t.start_time, '%H:%i') AS from_time, "
                "TIME_FORMAT(t.end_time, '%H:%i') AS to_time, "
                "b.branch, b.semester, b.section "
                "FROM timetable t "
                "JOIN batches b ON b.batch_id = t.batch_id "
                "LEFT JOIN subjects sub ON sub.subject_id = t.subject_id "
                "WHERE t." + column + " = %s AND t.day = %s "
                "AND t.entry_type NOT IN ('INTERVAL', 'LUNCH') "
                "AND t.start_time < %s AND t.end_time > %s"
            )
            params = [value, day, end_time, start_time]
            if entry_id:
                sql += " AND t.timetable_id <> %s"
                params.append(entry_id)
            sql += " LIMIT 1"
            return run_query(sql, tuple(params), fetch="one")

        def describe(row):
            what = row["subject_name"] or row["entry_type"].lower()
            return what, row["from_time"], row["to_time"]

        for d in days:

            row = clash("batch_id", batch_id, d) if batch_id else None
            if row:
                what, a, b = describe(row)
                return bad_request(
                    d + ": this branch, semester and section already has " + what +
                    " from " + a + " to " + b, 409
                )

            row = clash("teacher_id", teacher_id, d) if teacher_id else None
            if row:
                what, a, b = describe(row)
                return bad_request(
                    d + ": this teacher is already busy from " + a + " to " + b +
                    " (" + row["branch"] + ", semester " + str(row["semester"]) +
                    ", section " + row["section"] + ")", 409
                )

            row = clash("room_id", room_id, d) if room_id else None
            if row:
                what, a, b = describe(row)
                return bad_request(
                    d + ": this room is already booked from " + a + " to " + b +
                    " (" + row["branch"] + ", semester " + str(row["semester"]) +
                    ", section " + row["section"] + ")", 409
                )

        # 5. Create anything new the principal typed
        batch_id = get_or_create_batch(branch, semester, section)
        subject_id = None
        teacher_id = None

        if needs_details:
            subject_id = get_or_create_subject(subject_name, branch, semester)
            teacher_id = get_or_create_teacher(teacher_name)
            run_query(
                "INSERT IGNORE INTO teacher_subject (teacher_id, subject_id) VALUES (%s, %s)",
                (teacher_id, subject_id), commit=True
            )

        # 6. Save
        if entry_id is None:
            for d in days:
                run_query(
                    """
                    INSERT INTO timetable
                    (batch_id, day, start_time, end_time, entry_type, subject_id, teacher_id, room_id, created_by)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (batch_id, d, start_time, end_time, entry_type, subject_id, teacher_id, room_id, user_id),
                    commit=True
                )

            message = "Added to timetable!" if len(days) == 1 else "Added to " + str(len(days)) + " days!"
            return jsonify({"message": message, "days_added": len(days)}), 201

        if not run_query(
            "SELECT timetable_id FROM timetable WHERE timetable_id = %s", (entry_id,), fetch="one"
        ):
            return bad_request("Entry not found!", 404)

        run_query(
            """
            UPDATE timetable
            SET batch_id = %s, day = %s, start_time = %s, end_time = %s, entry_type = %s,
                subject_id = %s, teacher_id = %s, room_id = %s
            WHERE timetable_id = %s
            """,
            (batch_id, days[0], start_time, end_time, entry_type, subject_id, teacher_id, room_id, entry_id),
            commit=True
        )
        return jsonify({"message": "Timetable entry updated!"})

    except mysql.connector.IntegrityError:
        return bad_request("An entry with the same branch, semester, section, day and start time already exists", 409)

    except Exception as e:
        print("Save timetable error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/timetable", methods=["POST"])
@token_required
def add_timetable_entry(current_user_id):
    return save_entry(request.get_json(silent=True), current_user_id)


@app.route("/timetable/<int:timetable_id>", methods=["PUT"])
@token_required
def edit_timetable_entry(current_user_id, timetable_id):
    return save_entry(request.get_json(silent=True), current_user_id, timetable_id)


@app.route("/timetable/<int:timetable_id>", methods=["DELETE"])
@token_required
def delete_timetable_entry(current_user_id, timetable_id):
    try:
        _, changed = run_query(
            "DELETE FROM timetable WHERE timetable_id = %s", (timetable_id,), commit=True
        )

        if changed == 0:
            return bad_request("Entry not found!", 404)

        return jsonify({"message": "Entry removed!"})

    except Exception as e:
        print("Delete timetable error:", e)
        return bad_request("Something went wrong", 500)


# Run Flask
if __name__ == "__main__":
    app.run(debug=True)
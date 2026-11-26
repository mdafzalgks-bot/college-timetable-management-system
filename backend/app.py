from werkzeug.security import generate_password_hash, check_password_hash
from database import get_connection
import os
import random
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
# Small helpers & Audit Logger
# ---------------------------------------------------------------
def run_query(sql, params=None, fetch="all", commit=False):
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


def log_activity(user_id, action_type, description):
    try:
        run_query(
            "INSERT INTO activity_logs (user_id, action_type, description) VALUES (%s, %s, %s)",
            (user_id, action_type, description[:250]),
            commit=True
        )
    except Exception as e:
        print("Audit log skip:", e)


def clean(value):
    return str(value).strip() if value is not None else ""


def parse_semester(value):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if 1 <= number <= 8 else None


def to_minutes(value):
    try:
        hours, minutes = str(value).split(":")[:2]
        hours, minutes = int(hours), int(minutes)
        if 0 <= hours <= 23 and 0 <= minutes <= 59:
            return hours * 60 + minutes
    except (ValueError, TypeError):
        pass
    return None


def format_minutes(value):
    return str(value // 60).zfill(2) + ":" + str(value % 60).zfill(2)


def lab_end_minutes(start_min, break_list):
    end = start_min + 180
    for _ in range(5):
        extra = sum(be - bs for _, bs,
                    be in break_list if start_min < bs < end)
        end = start_min + 180 + extra
    return min(DAY_END, end)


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
    row = run_query(
        "SELECT teacher_id FROM teachers WHERE name = %s", (name,), fetch="one")
    return row["teacher_id"] if row else None


def get_or_create_teacher(name):
    found = find_teacher(name)
    if found:
        return found
    new_id, _ = run_query(
        "INSERT INTO teachers (name) VALUES (%s)", (name,), commit=True)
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


def fetch_batch_timetable(branch, semester, section):
    batch_id = find_batch(branch, semester, section)
    rows = []
    student_count = 0

    if batch_id:
        cnt_row = run_query(
            "SELECT COUNT(*) AS cnt FROM students WHERE batch_id = %s",
            (batch_id,), fetch="one"
        )
        student_count = cnt_row["cnt"] if cnt_row else 0

        rows = run_query(
            """
            SELECT t.timetable_id, t.day,
                   TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
                   TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
                   t.entry_type, t.room_id,
                   s.subject_name, te.name AS teacher_name,
                   r.room_number, r.capacity AS room_capacity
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
        row["student_count"] = student_count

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
                "room_capacity": None,
                "student_count": student_count,
                "is_break": True
            })

    rows.sort(key=lambda r: (DAYS.index(r["day"]), r["start_time"]))
    return rows


def fetch_teacher_schedule_data(teacher_id):
    teacher = run_query(
        "SELECT teacher_id, name, mobile, email FROM teachers WHERE teacher_id = %s",
        (teacher_id,), fetch="one"
    )
    if not teacher:
        return None

    rows = run_query(
        """
        SELECT t.timetable_id, t.day,
               TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
               TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
               t.entry_type,
               s.subject_name, r.room_number,
               b.branch, b.semester, b.section
        FROM timetable t
        JOIN batches b ON b.batch_id = t.batch_id
        LEFT JOIN subjects s ON s.subject_id = t.subject_id
        LEFT JOIN rooms r ON r.room_id = t.room_id
        WHERE t.teacher_id = %s AND t.entry_type NOT IN ('INTERVAL', 'LUNCH')
        """,
        (teacher_id,)
    )

    rows.sort(key=lambda r: (DAYS.index(r["day"]), r["start_time"]))

    break_list = [
        (to_minutes(b["start_time"]), to_minutes(b["end_time"]))
        for b in get_breaks()
    ]
    total_minutes = 0
    for r in rows:
        s_min = to_minutes(r["start_time"])
        e_min = to_minutes(r["end_time"])
        dur = e_min - s_min
        if r["entry_type"] == "LAB":
            dur -= sum(be - bs for bs, be in break_list if bs >
                       s_min and be < e_min)
        total_minutes += max(0, dur)

    return {
        "teacher": teacher,
        "entries": rows,
        "total_classes": len(rows),
        "total_hours": round(total_minutes / 60, 1)
    }


def compute_free_windows(busy_intervals, break_intervals):
    """Calculate free time windows between 09:00 and 16:00 excluding busy classes and breaks."""
    blocked = sorted(busy_intervals + break_intervals)
    merged = []
    for s, e in blocked:
        if not merged or s > merged[-1][1]:
            merged.append([s, e])
        else:
            merged[-1][1] = max(merged[-1][1], e)

    free_slots = []
    curr = DAY_START
    for s, e in merged:
        if s > curr:
            free_slots.append((curr, s))
        curr = max(curr, e)
    if curr < DAY_END:
        free_slots.append((curr, DAY_END))

    return [f"{format_minutes(s)} - {format_minutes(e)}" for s, e in free_slots]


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
        user = run_query("SELECT * FROM users WHERE email = %s",
                         (email,), fetch="one")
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
# Dashboard Summary, Activity Logs & Live Availability Finder
# ---------------------------------------------------------------
@app.route("/dashboard-stats", methods=["GET"])
@token_required
def get_dashboard_stats(current_user_id):
    try:
        teachers_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM teachers", fetch="one")["cnt"]
        students_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM students", fetch="one")["cnt"]
        classrooms_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM rooms WHERE room_type = 'CLASSROOM'", fetch="one"
        )["cnt"]
        labs_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM rooms WHERE room_type = 'LAB'", fetch="one"
        )["cnt"]
        classes_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM timetable WHERE entry_type NOT IN ('INTERVAL', 'LUNCH')",
            fetch="one"
        )["cnt"]

        busiest = run_query(
            """
            SELECT te.name, COUNT(t.timetable_id) AS class_count
            FROM timetable t
            JOIN teachers te ON te.teacher_id = t.teacher_id
            WHERE t.entry_type NOT IN ('INTERVAL', 'LUNCH')
            GROUP BY te.teacher_id
            ORDER BY class_count DESC
            LIMIT 1
            """,
            fetch="one"
        )

        return jsonify({
            "teachers": teachers_cnt,
            "students": students_cnt,
            "classrooms": classrooms_cnt,
            "labs": labs_cnt,
            "scheduled_classes": classes_cnt,
            "busiest_teacher": busiest
        })
    except Exception as e:
        print("Dashboard stats error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/activity-logs", methods=["GET"])
@token_required
def get_activity_logs(current_user_id):
    try:
        logs = run_query(
            """
            SELECT l.log_id, l.action_type, l.description,
                   DATE_FORMAT(l.created_at, '%d %b, %H:%i') AS timestamp,
                   COALESCE(u.username, 'Admin') AS admin_name
            FROM activity_logs l
            LEFT JOIN users u ON u.id = l.user_id
            ORDER BY l.log_id DESC
            LIMIT 25
            """
        )
        return jsonify(logs)
    except Exception as e:
        print("Activity logs error:", e)
        return jsonify([])


@app.route("/availability", methods=["GET"])
@token_required
def check_availability(current_user_id):
    day = clean(request.args.get("day"))
    start_time = clean(request.args.get("start_time"))
    end_time = clean(request.args.get("end_time"))

    if day not in DAYS:
        return bad_request("Choose a valid day (Monday to Saturday)")

    start_min = to_minutes(start_time)
    end_min = to_minutes(end_time)

    if start_min is None or end_min is None or start_min >= end_min:
        return bad_request("Enter a valid start and end time")

    try:
        day_entries = run_query(
            """
            SELECT t.timetable_id, t.room_id, t.teacher_id,
                   TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
                   TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
                   t.entry_type, s.subject_name,
                   te.name AS teacher_name, r.room_number,
                   b.branch, b.semester, b.section
            FROM timetable t
            JOIN batches b ON b.batch_id = t.batch_id
            LEFT JOIN subjects s ON s.subject_id = t.subject_id
            LEFT JOIN teachers te ON te.teacher_id = t.teacher_id
            LEFT JOIN rooms r ON r.room_id = t.room_id
            WHERE t.day = %s
              AND t.entry_type NOT IN ('INTERVAL', 'LUNCH')
            ORDER BY t.start_time
            """,
            (day,)
        )

        break_intervals = [
            (to_minutes(b["start_time"]), to_minutes(b["end_time"]))
            for b in get_breaks()
        ]

        busy_entries = [
            row for row in day_entries
            if to_minutes(row["start_time"]) < end_min and to_minutes(row["end_time"]) > start_min
        ]

        busy_room_ids = {row["room_id"]
                         for row in busy_entries if row["room_id"]}
        busy_teacher_ids = {row["teacher_id"]
                            for row in busy_entries if row["teacher_id"]}

        all_rooms = run_query(
            """
            SELECT room_id, room_number, room_type, capacity
            FROM rooms
            ORDER BY
                room_type ASC,
                (room_number REGEXP '^[0-9]+$') DESC,
                CAST(room_number AS UNSIGNED) ASC,
                LENGTH(room_number) ASC,
                room_number ASC
            """
        )

        all_teachers = run_query(
            """
            SELECT t.teacher_id, t.name, t.mobile, t.email,
                   GROUP_CONCAT(DISTINCT s.subject_name ORDER BY s.subject_name SEPARATOR ', ') AS subjects
            FROM teachers t
            LEFT JOIN teacher_subject ts ON ts.teacher_id = t.teacher_id
            LEFT JOIN subjects s ON s.subject_id = ts.subject_id
            GROUP BY t.teacher_id
            ORDER BY t.name
            """
        )

        free_rooms = []
        for r in all_rooms:
            if r["room_id"] not in busy_room_ids:
                r_busy = [
                    (to_minutes(e["start_time"]), to_minutes(e["end_time"]))
                    for e in day_entries if e["room_id"] == r["room_id"]
                ]
                r["free_windows"] = compute_free_windows(
                    r_busy, break_intervals)
                free_rooms.append(r)

        free_teachers = []
        for t in all_teachers:
            if t["teacher_id"] not in busy_teacher_ids:
                t_busy = [
                    (to_minutes(e["start_time"]), to_minutes(e["end_time"]))
                    for e in day_entries if e["teacher_id"] == t["teacher_id"]
                ]
                t["free_windows"] = compute_free_windows(
                    t_busy, break_intervals)
                free_teachers.append(t)

        return jsonify({
            "free_rooms": free_rooms,
            "free_teachers": free_teachers,
            "busy_entries": busy_entries
        })
    except Exception as e:
        print("Availability error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Public Student & Faculty Endpoints (No Login Required - Read Only)
# ---------------------------------------------------------------
@app.route("/public/batches", methods=["GET"])
def public_batches():
    try:
        batches = run_query(
            """
            SELECT b.batch_id, b.branch, b.semester, b.section,
                   COUNT(DISTINCT t.timetable_id) AS entries,
                   COUNT(DISTINCT s.student_id) AS student_count
            FROM batches b
            JOIN timetable t ON t.batch_id = b.batch_id
            LEFT JOIN students s ON s.batch_id = b.batch_id
            GROUP BY b.batch_id
            HAVING entries > 0
            ORDER BY b.branch, b.semester, b.section
            """
        )
        return jsonify(batches)
    except Exception as e:
        print("Public batches error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/public/timetable", methods=["GET"])
def public_timetable():
    branch = clean(request.args.get("branch"))
    semester = parse_semester(request.args.get("semester"))
    section = clean(request.args.get("section"))

    if not branch or not section or semester is None:
        return jsonify([])

    try:
        return jsonify(fetch_batch_timetable(branch, semester, section))
    except Exception as e:
        print("Public timetable error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/public/student/<roll_number>", methods=["GET"])
def public_student_lookup(roll_number):
    roll = clean(roll_number)
    if not roll:
        return bad_request("Roll number is required")

    try:
        student = run_query(
            """
            SELECT s.student_id, s.name, s.roll_number, s.department,
                   b.batch_id, b.branch, b.semester, b.section
            FROM students s
            JOIN batches b ON b.batch_id = s.batch_id
            WHERE LOWER(s.roll_number) = LOWER(%s)
            """,
            (roll,), fetch="one"
        )
        if not student:
            return bad_request("No student found with this roll number", 404)

        entries = fetch_batch_timetable(
            student["branch"], student["semester"], student["section"])
        return jsonify({"student": student, "entries": entries})
    except Exception as e:
        print("Public student lookup error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/public/teachers", methods=["GET"])
def public_teachers_list():
    try:
        return jsonify(run_query("SELECT teacher_id, name FROM teachers ORDER BY name"))
    except Exception as e:
        print("Public teachers error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/public/teacher/<int:teacher_id>/timetable", methods=["GET"])
def public_teacher_schedule(teacher_id):
    try:
        data = fetch_teacher_schedule_data(teacher_id)
        if not data:
            return bad_request("Teacher not found", 404)
        return jsonify(data)
    except Exception as e:
        print("Public teacher timetable error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Options (includes student_count per batch)
# ---------------------------------------------------------------
@app.route("/options", methods=["GET"])
@token_required
def get_options(current_user_id):
    try:
        batches = run_query(
            """
            SELECT b.batch_id, b.branch, b.semester, b.section,
                   COUNT(DISTINCT t.timetable_id) AS entries,
                   COUNT(DISTINCT s.student_id) AS student_count
            FROM batches b
            LEFT JOIN timetable t ON t.batch_id = b.batch_id
            LEFT JOIN students s ON s.batch_id = b.batch_id
            GROUP BY b.batch_id
            ORDER BY entries DESC, b.branch, b.semester, b.section
            """
        )
        return jsonify({"batches": batches})
    except Exception as e:
        print("Options error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Rooms (natural order sort, room-wise occupancy, add, bulk add, delete)
# ---------------------------------------------------------------
@app.route("/rooms", methods=["GET"])
@token_required
def get_rooms(current_user_id):
    try:
        return jsonify(run_query(
            """
            SELECT r.room_id, r.room_number, r.room_type, r.capacity,
                   COUNT(t.timetable_id) AS booked_slots
            FROM rooms r
            LEFT JOIN timetable t ON t.room_id = r.room_id AND t.entry_type NOT IN ('INTERVAL', 'LUNCH')
            GROUP BY r.room_id
            ORDER BY
                r.room_type ASC,
                (r.room_number REGEXP '^[0-9]+$') DESC,
                CAST(r.room_number AS UNSIGNED) ASC,
                LENGTH(r.room_number) ASC,
                r.room_number ASC
            """
        ))
    except Exception as e:
        print("Rooms error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/rooms/<int:room_id>/timetable", methods=["GET"])
@token_required
def get_room_timetable(current_user_id, room_id):
    try:
        room = run_query(
            "SELECT room_id, room_number, room_type, capacity FROM rooms WHERE room_id = %s",
            (room_id,), fetch="one"
        )
        if not room:
            return bad_request("Room not found", 404)

        rows = run_query(
            """
            SELECT t.timetable_id, t.day,
                   TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
                   TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
                   t.entry_type, s.subject_name, te.name AS teacher_name,
                   b.branch, b.semester, b.section
            FROM timetable t
            JOIN batches b ON b.batch_id = t.batch_id
            LEFT JOIN subjects s ON s.subject_id = t.subject_id
            LEFT JOIN teachers te ON te.teacher_id = t.teacher_id
            WHERE t.room_id = %s AND t.entry_type NOT IN ('INTERVAL', 'LUNCH')
            """,
            (room_id,)
        )

        rows.sort(key=lambda r: (DAYS.index(r["day"]), r["start_time"]))

        booked_minutes = sum(
            max(0, to_minutes(r["end_time"]) - to_minutes(r["start_time"]))
            for r in rows
        )
        utilization_pct = min(100, round((booked_minutes / (36 * 60)) * 100))

        return jsonify({
            "room": room,
            "entries": rows,
            "booked_hours": round(booked_minutes / 60, 1),
            "utilization_pct": utilization_pct
        })
    except Exception as e:
        print("Room timetable error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/rooms", methods=["POST"])
@token_required
def add_room(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    room_number = clean(data.get("room_number"))
    room_type = clean(data.get("room_type")).upper()
    try:
        capacity = int(data.get("capacity") or (
            30 if room_type == "LAB" else 60))
    except (TypeError, ValueError):
        return bad_request("Capacity must be a valid number")

    if not room_number:
        return bad_request("Room number is required")

    if room_type not in ("CLASSROOM", "LAB"):
        return bad_request("Room type must be CLASSROOM or LAB")

    if capacity < 1:
        return bad_request("Capacity must be at least 1")

    try:
        new_id, _ = run_query(
            "INSERT INTO rooms (room_number, room_type, capacity) VALUES (%s, %s, %s)",
            (room_number, room_type, capacity),
            commit=True
        )
        log_activity(current_user_id, "ROOM_ADD",
                     f"Added {room_type.lower()} {room_number} ({capacity} seats)")
        return jsonify({"message": "Room added!", "room_id": new_id}), 201

    except mysql.connector.IntegrityError:
        return bad_request("This room number already exists", 409)

    except Exception as e:
        print("Add room error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/rooms/bulk", methods=["POST"])
@token_required
def bulk_add_rooms(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    raw_rooms = clean(data.get("rooms"))
    room_type = clean(data.get("room_type")).upper()
    try:
        capacity = int(data.get("capacity") or (
            30 if room_type == "LAB" else 60))
    except (TypeError, ValueError):
        return bad_request("Capacity must be a valid number")

    if not raw_rooms or room_type not in ("CLASSROOM", "LAB"):
        return bad_request("Enter room numbers separated by commas and choose a room type")

    names = [clean(x) for x in raw_rooms.split(",") if clean(x)]
    if not names:
        return bad_request("No valid room names provided")

    added = 0
    try:
        for name in names:
            _, changed = run_query(
                "INSERT IGNORE INTO rooms (room_number, room_type, capacity) VALUES (%s, %s, %s)",
                (name, room_type, capacity),
                commit=True
            )
            added += changed
        if added:
            log_activity(current_user_id, "ROOM_BULK",
                         f"Bulk added {added} {room_type.lower()}(s)")
        return jsonify({"message": f"{added} new room(s) added!"}), 201
    except Exception as e:
        print("Bulk add rooms error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/rooms/<int:room_id>", methods=["DELETE"])
@token_required
def delete_room(current_user_id, room_id):
    try:
        _, changed = run_query(
            "DELETE FROM rooms WHERE room_id = %s",
            (room_id,),
            commit=True
        )
        if changed == 0:
            return bad_request("Room not found!", 404)

        log_activity(current_user_id, "ROOM_DEL",
                     f"Deleted room ID #{room_id}")
        return jsonify({"message": "Room deleted!"})

    except mysql.connector.IntegrityError:
        return bad_request("This room is used in the timetable. Remove those entries first.", 409)

    except Exception as e:
        print("Delete room error:", e)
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
        log_activity(current_user_id, "SUB_EDIT",
                     f"Renamed subject #{subject_id} to '{name}'")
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

        log_activity(current_user_id, "SUB_DEL",
                     f"Deleted subject #{subject_id}")
        return jsonify({"message": "Subject deleted!"})

    except mysql.connector.IntegrityError:
        return bad_request("This subject is used in the timetable. Remove those entries first.", 409)

    except Exception as e:
        print("Delete subject error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Teachers (list, add, edit, delete, teacher-wise timetable)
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


@app.route("/teachers/<int:teacher_id>/timetable", methods=["GET"])
@token_required
def get_teacher_timetable(current_user_id, teacher_id):
    try:
        data = fetch_teacher_schedule_data(teacher_id)
        if not data:
            return bad_request("Teacher not found!", 404)
        return jsonify(data)
    except Exception as e:
        print("Get teacher timetable error:", e)
        return bad_request("Something went wrong", 500)


def save_teacher(data, user_id, teacher_id=None):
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
            run_query("DELETE FROM teacher_subject WHERE teacher_id = %s",
                      (teacher_id,), commit=True)

        for s_name, s_branch, s_semester in cleaned:
            subject_id = get_or_create_subject(s_name, s_branch, s_semester)
            run_query(
                "INSERT IGNORE INTO teacher_subject (teacher_id, subject_id) VALUES (%s, %s)",
                (teacher_id, subject_id), commit=True
            )

        log_activity(user_id, "TEACHER_SAVE",
                     f"{'Added' if is_new else 'Updated'} faculty: {name}")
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
    return save_teacher(request.get_json(silent=True), current_user_id)


@app.route("/teachers/<int:teacher_id>", methods=["PUT"])
@token_required
def edit_teacher(current_user_id, teacher_id):
    return save_teacher(request.get_json(silent=True), current_user_id, teacher_id)


@app.route("/teachers/<int:teacher_id>", methods=["DELETE"])
@token_required
def delete_teacher(current_user_id, teacher_id):
    try:
        _, changed = run_query(
            "DELETE FROM teachers WHERE teacher_id = %s", (teacher_id,), commit=True
        )

        if changed == 0:
            return bad_request("Teacher not found!", 404)

        log_activity(current_user_id, "TEACHER_DEL",
                     f"Deleted teacher #{teacher_id}")
        return jsonify({"message": "Teacher deleted!"})

    except mysql.connector.IntegrityError:
        return bad_request("This teacher is used in the timetable. Remove those entries first.", 409)

    except Exception as e:
        print("Delete teacher error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Students (list, add, bulk add, edit, delete)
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


def save_student(data, user_id, student_id=None):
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
            log_activity(user_id, "STUDENT_ADD",
                         f"Enrolled {name} ({roll_number}) in {branch} Sem {semester}-{section}")
            return jsonify({"message": "Student added!", "student_id": new_id}), 201

        if not run_query(
            "SELECT student_id FROM students WHERE student_id = %s", (student_id,), fetch="one"
        ):
            return bad_request("Student not found!", 404)

        run_query(
            "UPDATE students SET name = %s, roll_number = %s, department = %s, batch_id = %s WHERE student_id = %s",
            (name, roll_number, department, batch_id, student_id), commit=True
        )
        log_activity(user_id, "STUDENT_EDIT",
                     f"Updated student {name} ({roll_number})")
        return jsonify({"message": "Student updated!"})

    except mysql.connector.IntegrityError:
        return bad_request("This roll number already exists", 409)

    except Exception as e:
        print("Save student error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/students", methods=["POST"])
@token_required
def add_student(current_user_id):
    return save_student(request.get_json(silent=True), current_user_id)


@app.route("/students/bulk", methods=["POST"])
@token_required
def bulk_add_students(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    department = clean(data.get("department"))
    branch = clean(data.get("branch"))
    semester = parse_semester(data.get("semester"))
    section = clean(data.get("section"))
    rows_text = clean(data.get("rows_text"))

    if not department or not branch or not section or semester is None or not rows_text:
        return bad_request("Department, branch, semester, section, and student list are required")

    lines = [line.strip() for line in rows_text.splitlines() if line.strip()]
    parsed = []
    for idx, line in enumerate(lines, start=1):
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 2 or not parts[0] or not parts[1]:
            return bad_request(f"Line {idx} invalid ('{line}'). Use format: RollNumber, Student Name")
        parsed.append((parts[0], parts[1]))

    try:
        batch_id = get_or_create_batch(branch, semester, section)
        added = 0
        skipped = 0
        for roll_no, s_name in parsed:
            _, changed = run_query(
                "INSERT IGNORE INTO students (name, roll_number, department, batch_id) VALUES (%s, %s, %s, %s)",
                (s_name, roll_no, department, batch_id), commit=True
            )
            if changed:
                added += 1
            else:
                skipped += 1

        if added:
            log_activity(current_user_id, "STUDENT_BULK",
                         f"Bulk imported {added} student(s) to {branch} Sem {semester}-{section}")
        msg = f"{added} student(s) imported!"
        if skipped:
            msg += f" ({skipped} duplicate roll number(s) skipped)"
        return jsonify({"message": msg, "added": added, "skipped": skipped}), 201

    except Exception as e:
        print("Bulk add students error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/students/<int:student_id>", methods=["PUT"])
@token_required
def edit_student(current_user_id, student_id):
    return save_student(request.get_json(silent=True), current_user_id, student_id)


@app.route("/students/<int:student_id>", methods=["DELETE"])
@token_required
def delete_student(current_user_id, student_id):
    try:
        _, changed = run_query(
            "DELETE FROM students WHERE student_id = %s", (student_id,), commit=True
        )

        if changed == 0:
            return bad_request("Student not found!", 404)

        log_activity(current_user_id, "STUDENT_DEL",
                     f"Removed student #{student_id}")
        return jsonify({"message": "Student deleted!"})

    except Exception as e:
        print("Delete student error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Break times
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

        log_activity(current_user_id, "BREAK_SET",
                     f"Set {break_type} break ({start_time} - {end_time})")
        return jsonify({"message": break_type.capitalize() + " time saved for every day and every branch!"})

    except Exception as e:
        print("Set break error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/breaks/<break_type>", methods=["DELETE"])
@token_required
def clear_break(current_user_id, break_type):
    break_type = break_type.upper()

    try:
        run_query("DELETE FROM breaks WHERE break_type = %s",
                  (break_type,), commit=True)
        log_activity(current_user_id, "BREAK_DEL",
                     f"Cleared {break_type} break")
        return jsonify({"message": "Break time cleared"})
    except Exception as e:
        print("Clear break error:", e)
        return bad_request("Something went wrong", 500)


# ---------------------------------------------------------------
# Timetable (view, add, edit, delete, clear batch, proxy, clone, auto-generate)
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
        return jsonify(fetch_batch_timetable(branch, semester, section))
    except Exception as e:
        print("Get timetable error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/timetable/proxy", methods=["POST"])
@token_required
def assign_proxy_teacher(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    timetable_id = data.get("timetable_id")
    substitute_teacher_id = data.get("substitute_teacher_id")

    if not timetable_id or not substitute_teacher_id:
        return bad_request("timetable_id and substitute_teacher_id are required")

    try:
        entry = run_query(
            """
            SELECT t.timetable_id, t.day,
                   TIME_FORMAT(t.start_time, '%H:%i') AS start_time,
                   TIME_FORMAT(t.end_time, '%H:%i') AS end_time,
                   s.subject_name, b.branch, b.semester, b.section,
                   te.name AS old_teacher
            FROM timetable t
            JOIN batches b ON b.batch_id = t.batch_id
            LEFT JOIN subjects s ON s.subject_id = t.subject_id
            LEFT JOIN teachers te ON te.teacher_id = t.teacher_id
            WHERE t.timetable_id = %s
            """,
            (timetable_id,), fetch="one"
        )
        if not entry:
            return bad_request("Class entry not found", 404)

        sub_teacher = run_query(
            "SELECT teacher_id, name FROM teachers WHERE teacher_id = %s",
            (substitute_teacher_id,), fetch="one"
        )
        if not sub_teacher:
            return bad_request("Substitute teacher not found", 404)

        clash = run_query(
            """
            SELECT 1 FROM timetable
            WHERE teacher_id = %s AND day = %s AND timetable_id <> %s
              AND entry_type NOT IN ('INTERVAL', 'LUNCH')
              AND start_time < %s AND end_time > %s
            LIMIT 1
            """,
            (substitute_teacher_id,
             entry["day"], timetable_id, entry["end_time"], entry["start_time"]),
            fetch="one"
        )
        if clash:
            return bad_request(f"{sub_teacher['name']} is already busy during this slot!", 409)

        run_query(
            "UPDATE timetable SET teacher_id = %s WHERE timetable_id = %s",
            (substitute_teacher_id, timetable_id), commit=True
        )

        log_activity(
            current_user_id,
            "PROXY_ASSIGN",
            f"Proxy: {sub_teacher['name']} replaced {entry['old_teacher']} ({entry['branch']} Sem {entry['semester']}-{entry['section']}, {entry['day']} {entry['start_time']})"
        )
        return jsonify({
            "message": f"Assigned {sub_teacher['name']} as substitute teacher for {entry['day']} ({entry['start_time']} - {entry['end_time']})!"
        })
    except Exception as e:
        print("Assign proxy error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/timetable/batch", methods=["DELETE"])
@token_required
def clear_batch_timetable(current_user_id):
    branch = clean(request.args.get("branch"))
    semester = parse_semester(request.args.get("semester"))
    section = clean(request.args.get("section"))

    if not branch or not section or semester is None:
        return bad_request("Branch, semester, and section are required")

    try:
        batch_id = find_batch(branch, semester, section)
        if not batch_id:
            return bad_request("Batch not found", 404)

        _, deleted = run_query(
            "DELETE FROM timetable WHERE batch_id = %s", (batch_id,), commit=True
        )
        log_activity(current_user_id, "BATCH_CLEAR",
                     f"Cleared {deleted} entries for {branch} Sem {semester}-{section}")
        return jsonify({"message": f"Cleared {deleted} scheduled entry(s) for {branch} Sem {semester} Sec {section}!"})
    except Exception as e:
        print("Clear batch error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/timetable/clone", methods=["POST"])
@token_required
def clone_day_schedule(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    branch = clean(data.get("branch"))
    semester = parse_semester(data.get("semester"))
    section = clean(data.get("section"))
    from_day = clean(data.get("from_day"))
    to_day = clean(data.get("to_day"))

    if not branch or not section or semester is None:
        return bad_request("Branch, semester, and section are required")

    if from_day not in DAYS or to_day not in DAYS or from_day == to_day:
        return bad_request("Choose two different valid days")

    try:
        batch_id = find_batch(branch, semester, section)
        if not batch_id:
            return bad_request("Batch not found", 404)

        source_rows = run_query(
            """
            SELECT start_time, end_time, entry_type, subject_id, teacher_id, room_id
            FROM timetable
            WHERE batch_id = %s AND day = %s AND entry_type NOT IN ('INTERVAL', 'LUNCH')
            """,
            (batch_id, from_day)
        )

        if not source_rows:
            return bad_request(f"No entries on {from_day} to copy", 400)

        copied = 0
        skipped = 0

        for r in source_rows:
            batch_clash = run_query(
                "SELECT 1 FROM timetable WHERE batch_id = %s AND day = %s "
                "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                (batch_id, to_day, r["end_time"], r["start_time"]), fetch="one"
            )
            teacher_clash = None
            if r["teacher_id"]:
                teacher_clash = run_query(
                    "SELECT 1 FROM timetable WHERE teacher_id = %s AND day = %s "
                    "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                    (r["teacher_id"], to_day, r["end_time"],
                     r["start_time"]), fetch="one"
                )
            room_clash = None
            if r["room_id"]:
                room_clash = run_query(
                    "SELECT 1 FROM timetable WHERE room_id = %s AND day = %s "
                    "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                    (r["room_id"], to_day, r["end_time"],
                     r["start_time"]), fetch="one"
                )

            if batch_clash or teacher_clash or room_clash:
                skipped += 1
                continue

            run_query(
                """
                INSERT INTO timetable
                (batch_id, day, start_time, end_time, entry_type, subject_id, teacher_id, room_id, created_by)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (batch_id, to_day, r["start_time"], r["end_time"], r["entry_type"],
                 r["subject_id"], r["teacher_id"], r["room_id"], current_user_id),
                commit=True
            )
            copied += 1

        if copied:
            log_activity(current_user_id, "DAY_CLONE",
                         f"Cloned {copied} classes from {from_day} to {to_day} ({branch} Sem {semester}-{section})")

        msg = f"Copied {copied} entry(s) from {from_day} to {to_day}!"
        if skipped:
            msg += f" ({skipped} skipped due to time/teacher/room clash)"
        return jsonify({"message": msg, "copied": copied, "skipped": skipped}), 201

    except Exception as e:
        print("Clone day error:", e)
        return bad_request("Something went wrong", 500)


@app.route("/timetable/auto-generate", methods=["POST"])
@token_required
def auto_generate_timetable(current_user_id):
    data = request.get_json(silent=True)
    if not data:
        return bad_request("JSON data is required")

    branch = clean(data.get("branch"))
    semester = parse_semester(data.get("semester"))
    section = clean(data.get("section"))
    try:
        classes_per_subject = int(data.get("classes_per_subject") or 3)
    except (TypeError, ValueError):
        classes_per_subject = 3

    if not branch or not section or semester is None:
        return bad_request("Branch, semester, and section are required")

    classes_per_subject = max(1, min(6, classes_per_subject))

    try:
        pairs = run_query(
            """
            SELECT s.subject_id, s.subject_name, ts.teacher_id
            FROM subjects s
            JOIN teacher_subject ts ON ts.subject_id = s.subject_id
            WHERE LOWER(s.branch) = LOWER(%s) AND s.semester = %s
            ORDER BY s.subject_name
            """,
            (branch, semester)
        )

        if not pairs:
            return bad_request(
                f"No subjects with assigned teachers found for {branch} Semester {semester}. "
                "Assign subjects to teachers in the Teachers tab first!", 400
            )

        subject_teacher = {}
        for p in pairs:
            subject_teacher.setdefault(p["subject_id"], p["teacher_id"])

        batch_id = get_or_create_batch(branch, semester, section)

        student_cnt = run_query(
            "SELECT COUNT(*) AS cnt FROM students WHERE batch_id = %s",
            (batch_id,), fetch="one"
        )["cnt"]

        classrooms = run_query(
            """
            SELECT room_id, capacity FROM rooms
            WHERE room_type = 'CLASSROOM'
            ORDER BY (capacity >= %s) DESC, capacity ASC, room_number ASC
            """,
            (student_cnt,)
        )

        if not classrooms:
            return bad_request("No classrooms available in the Rooms tab!", 400)

        break_list = [
            (to_minutes(b["start_time"]), to_minutes(b["end_time"]))
            for b in get_breaks()
        ]
        hourly_slots = []
        for h in range(9, 16):
            s_min = h * 60
            e_min = (h + 1) * 60
            if any(bs < e_min and be > s_min for bs, be in break_list):
                continue
            hourly_slots.append((format_minutes(s_min), format_minutes(e_min)))

        if not hourly_slots:
            return bad_request("No valid 1-hour slots available outside breaks!", 400)

        tasks = []
        for sub_id, teach_id in subject_teacher.items():
            for _ in range(classes_per_subject):
                tasks.append((sub_id, teach_id))
        random.shuffle(tasks)

        created = 0
        for sub_id, teach_id in tasks:
            placed = False
            day_order = list(DAYS)
            random.shuffle(day_order)

            for d in day_order:
                already_today = run_query(
                    "SELECT 1 FROM timetable WHERE batch_id = %s AND day = %s AND subject_id = %s LIMIT 1",
                    (batch_id, d, sub_id), fetch="one"
                )
                if already_today:
                    continue

                for s_time, e_time in hourly_slots:
                    b_clash = run_query(
                        "SELECT 1 FROM timetable WHERE batch_id = %s AND day = %s "
                        "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                        (batch_id, d, e_time, s_time), fetch="one"
                    )
                    if b_clash:
                        continue

                    t_clash = run_query(
                        "SELECT 1 FROM timetable WHERE teacher_id = %s AND day = %s "
                        "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                        (teach_id, d, e_time, s_time), fetch="one"
                    )
                    if t_clash:
                        continue

                    chosen_room = None
                    for rm in classrooms:
                        r_clash = run_query(
                            "SELECT 1 FROM timetable WHERE room_id = %s AND day = %s "
                            "AND entry_type NOT IN ('INTERVAL', 'LUNCH') AND start_time < %s AND end_time > %s LIMIT 1",
                            (rm["room_id"], d, e_time, s_time), fetch="one"
                        )
                        if not r_clash:
                            chosen_room = rm["room_id"]
                            break

                    if not chosen_room:
                        continue

                    run_query(
                        """
                        INSERT INTO timetable
                        (batch_id, day, start_time, end_time, entry_type, subject_id, teacher_id, room_id, created_by)
                        VALUES (%s, %s, %s, %s, 'SUBJECT', %s, %s, %s, %s)
                        """,
                        (batch_id, d, s_time, e_time, sub_id,
                         teach_id, chosen_room, current_user_id),
                        commit=True
                    )
                    created += 1
                    placed = True
                    break

                if placed:
                    break

        if created:
            log_activity(current_user_id, "AUTO_GEN",
                         f"Auto-generated {created} classes for {branch} Sem {semester}-{section}")

        return jsonify({
            "message": f"Auto-generated {created} clash-free class(es) for {branch} Sem {semester} Sec {section}!",
            "created": created
        }), 201

    except Exception as e:
        print("Auto-generate error:", e)
        return bad_request("Something went wrong", 500)


def save_entry(data, user_id, entry_id=None):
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
    ignore_capacity = bool(data.get("ignore_capacity"))

    days = data.get("days")
    if not days:
        days = [data.get("day")]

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
        if needs_details:
            room = run_query(
                "SELECT room_number, room_type, capacity FROM rooms WHERE room_id = %s",
                (room_id,), fetch="one"
            )
            if not room:
                return bad_request("Room not found", 404)

            wanted_room = "LAB" if entry_type == "LAB" else "CLASSROOM"
            if room["room_type"] != wanted_room:
                return bad_request("Use a " + wanted_room + " room for this entry")

            existing_batch_id = find_batch(branch, semester, section)
            if existing_batch_id and not ignore_capacity:
                count_row = run_query(
                    "SELECT COUNT(*) AS cnt FROM students WHERE batch_id = %s",
                    (existing_batch_id,), fetch="one"
                )
                student_cnt = count_row["cnt"] if count_row else 0
                if student_cnt > room["capacity"]:
                    return jsonify({
                        "message": f"Capacity Warning: {branch} Sem {semester} Sec {section} has {student_cnt} students, "
                                   f"but Room {room['room_number']} only seats {room['capacity']}.",
                                   "capacity_exceeded": True
                                   }), 409

        break_list = [
            (b["break_type"], to_minutes(b["start_time"]), to_minutes(b["end_time"]))
            for b in get_breaks()
        ]
        overlapping = [(t, bs, be) for (t, bs, be)
                       in break_list if bs < end_min and be > start_min]

        if entry_type == "LAB":
            for t, bs, be in overlapping:
                if (bs <= start_min < be) or (bs < end_min <= be):
                    return bad_request(
                        "Lab cannot start or end inside the " + t.lower() +
                        " break (" + format_minutes(bs) + " to " +
                        format_minutes(be) + ").", 409
                    )

            lab_minutes = (end_min - start_min) - \
                sum(be - bs for _, bs, be in overlapping)

            if lab_minutes < 90 or lab_minutes > 240:
                return bad_request(
                    "Lab duration (excluding breaks) must be between 1.5 hours (90 mins) and 4 hours (240 mins)."
                )

        elif overlapping:
            t, bs, be = overlapping[0]
            return bad_request(
                "This time overlaps the " + t.lower() + " break (" +
                format_minutes(bs) + " to " + format_minutes(be) + ")", 409
            )

        batch_id = find_batch(branch, semester, section)
        teacher_id = find_teacher(teacher_name) if teacher_name else None

        def clash(column, value, day):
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

        if entry_id is None:
            for d in days:
                run_query(
                    """
                    INSERT INTO timetable
                    (batch_id, day, start_time, end_time, entry_type, subject_id, teacher_id, room_id, created_by)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (batch_id, d, start_time, end_time, entry_type,
                     subject_id, teacher_id, room_id, user_id),
                    commit=True
                )

            label = subject_name or entry_type
            log_activity(
                user_id, "TT_ADD", f"Scheduled {label} ({branch} Sem {semester}-{section}) on {', '.join(days)} at {start_time}")
            message = "Added to timetable!" if len(
                days) == 1 else "Added to " + str(len(days)) + " days!"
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
            (batch_id, days[0], start_time, end_time, entry_type,
             subject_id, teacher_id, room_id, entry_id),
            commit=True
        )
        label = subject_name or entry_type
        log_activity(user_id, "TT_EDIT",
                     f"Updated {label} ({branch} Sem {semester}-{section}) on {days[0]}")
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

        log_activity(current_user_id, "TT_DEL",
                     f"Removed timetable entry #{timetable_id}")
        return jsonify({"message": "Entry removed!"})

    except Exception as e:
        print("Delete timetable error:", e)
        return bad_request("Something went wrong", 500)


# Run Flask
if __name__ == "__main__":
    app.run(debug=True)

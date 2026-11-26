import React, { useEffect, useState } from "react";
import { getApi, DAYS } from "../api";

function Rooms({ onLogout }) {
    const [rooms, setRooms] = useState([]);
    const [roomNumber, setRoomNumber] = useState("");
    const [roomType, setRoomType] = useState("CLASSROOM");
    const [capacity, setCapacity] = useState("60");

    const [bulkMode, setBulkMode] = useState(false);
    const [bulkText, setBulkText] = useState("");
    const [roomSchedule, setRoomSchedule] = useState(null);

    const handleError = (error, fallback) => {
        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }
    };

    const fetchRooms = async () => {
        try {
            const response = await getApi().get("/rooms");
            setRooms(response.data);
        } catch (error) {
            handleError(error, "Unable to load rooms");
        }
    };

    useEffect(() => {
        fetchRooms();
    }, []);

    const handleTypeChange = (val) => {
        setRoomType(val);
        setCapacity(val === "LAB" ? "30" : "60");
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        try {
            if (bulkMode) {
                const res = await getApi().post("/rooms/bulk", {
                    rooms: bulkText,
                    room_type: roomType,
                    capacity: Number(capacity)
                });
                alert(res.data.message);
                setBulkText("");
            } else {
                if (!roomNumber.trim()) {
                    alert("Enter a room number or name");
                    return;
                }
                await getApi().post("/rooms", {
                    room_number: roomNumber.trim(),
                    room_type: roomType,
                    capacity: Number(capacity)
                });
                alert("Room added!");
                setRoomNumber("");
            }

            fetchRooms();
        } catch (error) {
            handleError(error, "Could not add room");
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm("Delete this room?")) return;

        try {
            await getApi().delete(`/rooms/${id}`);
            if (roomSchedule?.room?.room_id === id) setRoomSchedule(null);
            fetchRooms();
        } catch (error) {
            handleError(error, "Could not delete room");
        }
    };

    const viewRoomSchedule = async (roomId) => {
        try {
            const res = await getApi().get(`/rooms/${roomId}/timetable`);
            setRoomSchedule(res.data);
            window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (error) {
            handleError(error, "Unable to load room occupancy");
        }
    };

    return (
        <div>
            {roomSchedule && (
                <div className="panel" style={{ borderColor: "#2563eb", background: "#f8fafc" }}>
                    <div className="row" style={{ justifyContent: "space-between", marginBottom: "12px" }}>
                        <div>
                            <h3 style={{ margin: 0 }}>
                                Room {roomSchedule.room.room_number} Occupancy ({roomSchedule.room.room_type})
                            </h3>
                            <p className="muted">
                                Capacity: <strong>{roomSchedule.room.capacity} seats</strong> | Booked: <strong>{roomSchedule.booked_hours} hrs/week</strong> | Utilization: <strong>{roomSchedule.utilization_pct}%</strong>
                            </p>
                        </div>
                        <button type="button" className="tab" onClick={() => setRoomSchedule(null)}>
                            Close
                        </button>
                    </div>

                    {roomSchedule.entries.length === 0 ? (
                        <p className="muted">This room has no classes scheduled yet (0% occupied).</p>
                    ) : (
                        <div className="week-grid">
                            {DAYS.map((d) => {
                                const list = roomSchedule.entries.filter((en) => en.day === d);
                                return (
                                    <div key={d} className="week-col">
                                        <div className="week-col-header">{d}</div>
                                        {list.length === 0 ? (
                                            <p className="muted" style={{ padding: "8px", fontSize: "13px" }}>
                                                Empty all day
                                            </p>
                                        ) : (
                                            list.map((en) => (
                                                <div key={en.timetable_id} className={"entry week-card type-" + en.entry_type}>
                                                    <div className="entry-time">{en.start_time} - {en.end_time}</div>
                                                    <div className="entry-title">{en.subject_name}</div>
                                                    <div className="muted" style={{ fontSize: "12px" }}>
                                                        {en.branch} Sem {en.semester}-{en.section}
                                                    </div>
                                                    <div className="muted" style={{ fontSize: "12px" }}>
                                                        {en.teacher_name}
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            <div className="panel">
                <div className="row" style={{ justifyContent: "space-between", marginBottom: "10px" }}>
                    <h3>{bulkMode ? "Bulk add rooms / labs" : "Add a room or lab"}</h3>
                    <button
                        type="button"
                        className="tab"
                        onClick={() => setBulkMode(!bulkMode)}
                    >
                        {bulkMode ? "Switch to Single Room" : "Bulk Add Multiple"}
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="form-grid">
                        {bulkMode ? (
                            <div>
                                <label htmlFor="r-bulk">Room Numbers (comma separated)</label>
                                <input
                                    id="r-bulk"
                                    type="text"
                                    placeholder="e.g. 103, 104, 105, 201"
                                    value={bulkText}
                                    onChange={(e) => setBulkText(e.target.value)}
                                    required
                                />
                            </div>
                        ) : (
                            <div>
                                <label htmlFor="r-number">Room Number / Name</label>
                                <input
                                    id="r-number"
                                    type="text"
                                    placeholder="e.g. 101, CS-Lab-1"
                                    value={roomNumber}
                                    onChange={(e) => setRoomNumber(e.target.value)}
                                    required
                                />
                            </div>
                        )}

                        <div>
                            <label htmlFor="r-type">Room Type</label>
                            <select
                                id="r-type"
                                value={roomType}
                                onChange={(e) => handleTypeChange(e.target.value)}
                            >
                                <option value="CLASSROOM">Classroom</option>
                                <option value="LAB">Lab</option>
                            </select>
                        </div>

                        <div>
                            <label htmlFor="r-cap">Seating Capacity</label>
                            <input
                                id="r-cap"
                                type="number"
                                min="1"
                                max="500"
                                value={capacity}
                                onChange={(e) => setCapacity(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    <button type="submit">{bulkMode ? "Add all rooms" : "Add room"}</button>
                </form>
            </div>

            <div className="panel">
                <h3>All rooms ({rooms.length})</h3>

                {rooms.length === 0 ? (
                    <p className="muted">No rooms yet. Add a classroom or lab above.</p>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>Room Number</th>
                                <th>Type</th>
                                <th>Seating Capacity</th>
                                <th>Weekly Slots</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rooms.map((room) => (
                                <tr key={room.room_id}>
                                    <td><strong>{room.room_number}</strong></td>
                                    <td>{room.room_type === "LAB" ? "Lab" : "Classroom"}</td>
                                    <td>{room.capacity} seats</td>
                                    <td>{room.booked_slots || 0} classes</td>
                                    <td>
                                        <button
                                            className="tab"
                                            onClick={() => viewRoomSchedule(room.room_id)}
                                        >
                                            Occupancy
                                        </button>
                                        <button
                                            className="danger"
                                            onClick={() => handleDelete(room.room_id)}
                                        >
                                            Delete
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

export default Rooms;
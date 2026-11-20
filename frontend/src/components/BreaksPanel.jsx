import React, { useEffect, useState } from "react";
import { getApi } from "../api";

const BREAKS = [
    { type: "INTERVAL", label: "Interval" },
    { type: "LUNCH", label: "Lunch" }
];

const emptyTimes = {
    INTERVAL: { start: "", end: "" },
    LUNCH: { start: "", end: "" }
};

// Interval and lunch are set once here. They apply to every day and every branch.
function BreaksPanel({ onLogout, onSaved }) {

    const [times, setTimes] = useState(emptyTimes);

    const handleError = (error, fallback) => {

        if (error.response?.status === 401) {
            alert("Session expired. Please login again.");
            onLogout();
        } else {
            alert(error.response?.data?.message || fallback);
        }

    };

    const load = async () => {

        try {

            const response = await getApi().get("/breaks");

            const next = {
                INTERVAL: { start: "", end: "" },
                LUNCH: { start: "", end: "" }
            };

            response.data.forEach((b) => {
                next[b.break_type] = { start: b.start_time, end: b.end_time };
            });

            setTimes(next);

        } catch (error) {

            handleError(error, "Unable to load break times");

        }

    };

    useEffect(() => {

        load();

    }, []);

    const setTime = (type, field, value) => {

        setTimes({ ...times, [type]: { ...times[type], [field]: value } });

    };

    const save = async (type) => {

        const { start, end } = times[type];

        if (!start || !end) {
            alert("Choose both a start time and an end time");
            return;
        }

        try {

            const response = await getApi().put(`/breaks/${type}`, {
                start_time: start,
                end_time: end
            });

            alert(response.data.message);

            load();
            onSaved();

        } catch (error) {

            handleError(error, "Could not save break time");

        }

    };

    const clear = async (type) => {

        if (!window.confirm("Clear this break time?")) return;

        try {

            await getApi().delete(`/breaks/${type}`);

            load();
            onSaved();

        } catch (error) {

            handleError(error, "Could not clear break time");

        }

    };

    return (

        <div className="panel">

            <h3>Interval and lunch</h3>

            <p className="muted">
                Set these once. They appear on every day, for every branch, semester and section.
            </p>

            {BREAKS.map((b) => (

                <div key={b.type} className="break-row">

                    <span className="break-name">{b.label}</span>

                    <input
                        type="time"
                        min="09:00"
                        max="16:00"
                        value={times[b.type].start}
                        onChange={(e) => setTime(b.type, "start", e.target.value)}
                        aria-label={b.label + " starts"}
                    />

                    <span>to</span>

                    <input
                        type="time"
                        min="09:00"
                        max="16:00"
                        value={times[b.type].end}
                        onChange={(e) => setTime(b.type, "end", e.target.value)}
                        aria-label={b.label + " ends"}
                    />

                    <button onClick={() => save(b.type)}>Save</button>

                    <button className="tab" onClick={() => clear(b.type)}>Clear</button>

                </div>

            ))}

        </div>

    );

}

export default BreaksPanel;
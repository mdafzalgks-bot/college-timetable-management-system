import React, { useState } from "react";

import TimetableView from "./TimetableView";
import Teachers from "./Teachers";
import Subjects from "./Subjects";
import Students from "./Students";

import "../timetable.css";

const TABS = [
    { id: "timetable", label: "Timetable" },
    { id: "teachers", label: "Teachers" },
    { id: "subjects", label: "Subjects" },
    { id: "students", label: "Students" }
];

function PrincipalDashboard({ onLogout }) {

    const [tab, setTab] = useState("timetable");

    return (

        <div className="dashboard">

            <div className="topbar">

                <div>
                    <h2>College Timetable</h2>
                    <p className="muted">
                        Signed in as {sessionStorage.getItem("name")}
                    </p>
                </div>

                <button onClick={onLogout}>
                    Logout
                </button>

            </div>

            <div className="tabs">

                {TABS.map((t) => (

                    <button
                        key={t.id}
                        className={tab === t.id ? "tab active" : "tab"}
                        onClick={() => setTab(t.id)}
                    >
                        {t.label}
                    </button>

                ))}

            </div>

            {tab === "timetable" && <TimetableView onLogout={onLogout} />}
            {tab === "teachers" && <Teachers onLogout={onLogout} />}
            {tab === "subjects" && <Subjects onLogout={onLogout} />}
            {tab === "students" && <Students onLogout={onLogout} />}

        </div>

    );

}

export default PrincipalDashboard;
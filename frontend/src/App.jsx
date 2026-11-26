import React, { useState } from "react";

import Login from "./components/Login";
import PrincipalDashboard from "./components/PrincipalDashboard";
import PublicTimetable from "./components/PublicTimetable";

function App() {

    const [token, setToken] = useState(
        sessionStorage.getItem("token")
    );

    const [showPublic, setShowPublic] = useState(false);

    const handleLogin = (newToken) => {
        setToken(newToken);
        setShowPublic(false);
    };

    const handleLogout = () => {
        sessionStorage.removeItem("token");
        sessionStorage.removeItem("name");
        setToken(null);
        setShowPublic(false);
    };

    if (showPublic) {
        return (
            <PublicTimetable
                isLoggedIn={Boolean(token)}
                onSwitchToLogin={() => setShowPublic(false)}
            />
        );
    }

    if (token) {
        return (
            <PrincipalDashboard
                onLogout={handleLogout}
                onOpenPublic={() => setShowPublic(true)}
            />
        );
    }

    return (
        <Login
            onLogin={handleLogin}
            onOpenPublic={() => setShowPublic(true)}
        />
    );

}

export default App;
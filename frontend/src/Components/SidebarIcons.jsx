const base = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    focusable: "false",
};

export function DashboardIcon() {
    return (
        <svg {...base}>
            <rect x="3" y="3" width="7.5" height="9" rx="1.8" />
            <rect x="13.5" y="3" width="7.5" height="5.5" rx="1.8" />
            <rect x="13.5" y="11.5" width="7.5" height="9.5" rx="1.8" />
            <rect x="3" y="15.5" width="7.5" height="5.5" rx="1.8" />
        </svg>
    );
}

export function MarketsIcon() {
    return (
        <svg {...base}>
            <path d="M3 3v18h18" />
            <path d="M7 15l3.5-4 3 2.5L19 7" />
            <path d="M15 7h4v4" />
        </svg>
    );
}

export function PortfolioIcon() {
    return (
        <svg {...base}>
            <rect x="3" y="7" width="18" height="13" rx="2.2" />
            <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
            <path d="M3 13h18" />
            <path d="M10.5 13v1.5h3V13" />
        </svg>
    );
}

export function AIIcon() {
    return (
        <svg {...base}>
            <rect x="5" y="8" width="14" height="11" rx="3" />
            <path d="M12 8V5" />
            <circle cx="12" cy="3.7" r="1.2" />
            <circle cx="9.3" cy="13" r="1" fill="currentColor" stroke="none" />
            <circle cx="14.7" cy="13" r="1" fill="currentColor" stroke="none" />
            <path d="M9.5 16.2h5" />
            <path d="M2.5 12.5v2M21.5 12.5v2" />
        </svg>
    );
}

export function CalendarIcon() {
    return (
        <svg {...base}>
            <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
            <path d="M3.5 10h17" />
            <path d="M8 3v4M16 3v4" />
            <path d="M8 14h.01M12 14h.01M16 14h.01M8 17.2h.01M12 17.2h.01" />
        </svg>
    );
}

export function HistoryIcon() {
    return (
        <svg {...base}>
            <path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2" />
            <path d="M3.5 4.5v4h4" />
            <path d="M12 7.5V12l3 2" />
        </svg>
    );
}

export function SettingsIcon() {
    return (
        <svg {...base}>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
    );
}

export function IntelligenceIcon() {
    return (
        <svg {...base}>
            <path d="M3 12h4l2.5-7 5 14 2.5-7H21" />
        </svg>
    );
}

export function SunIcon() {
    return (
        <svg {...base}>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
    );
}

export function MoonIcon() {
    return (
        <svg {...base}>
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
    );
}

export function BellIcon() {
    return (
        <svg {...base}>
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
    );
}

export function UserIcon() {
    return (
        <svg {...base}>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
    );
}

export function LogoutIcon() {
    return (
        <svg {...base}>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="M16 17l5-5-5-5" />
            <path d="M21 12H9" />
        </svg>
    );
}

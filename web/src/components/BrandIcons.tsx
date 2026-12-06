import React from "react";

type IconProps = {
  size?: number;
  className?: string;
};

export function GmailIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M6 14.5V36C6 37.6569 7.34315 39 9 39H14V22.5L6 14.5Z" fill="#4285F4" />
      <path d="M42 14.5V36C42 37.6569 40.6569 39 39 39H34V22.5L42 14.5Z" fill="#34A853" />
      <path d="M34 22.5V11L24 19L14 11V22.5L24 30.5L34 22.5Z" fill="#EA4335" />
      <path d="M42 12.2C42 10.1 39.6 8.9 37.9 10.2L34 13.1V22.5L42 16.2V12.2Z" fill="#FBBC05" />
      <path d="M6 12.2C6 10.1 8.4 8.9 10.1 10.2L14 13.1V22.5L6 16.2V12.2Z" fill="#C5221F" />
    </svg>
  );
}

export function GoogleDriveIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M18.2 8H29.8L41.5 28.2H29.9L18.2 8Z" fill="#FBBC05" />
      <path d="M6.5 28.2L12.3 38.2L24 18L18.2 8L6.5 28.2Z" fill="#0F9D58" />
      <path d="M12.3 38.2H35.7L41.5 28.2H18.1L12.3 38.2Z" fill="#4285F4" />
      <path d="M18.1 28.2L12.3 38.2L24 38.2L29.9 28.2H18.1Z" fill="#1967D2" opacity="0.25" />
    </svg>
  );
}

export function GoogleCalendarIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="7" y="7" width="34" height="34" rx="5" fill="#FFFFFF" stroke="#E4E4E7" strokeWidth="1.5" />
      <path d="M7 12C7 9.23858 9.23858 7 12 7H36C38.7614 7 41 9.23858 41 12V16H7V12Z" fill="#4285F4" />
      <path d="M33 41H12C9.23858 41 7 38.7614 7 36V33H33V41Z" fill="#34A853" />
      <path d="M41 16V33H33V16H41Z" fill="#FBBC05" />
      <path d="M41 33L33 41V33H41Z" fill="#EA4335" />
      <text x="24" y="29" textAnchor="middle" fill="#18181B" fontSize="13.5" fontWeight="700" fontFamily="system-ui, sans-serif">
        31
      </text>
    </svg>
  );
}

export function GoogleWorkspaceIcon({ size = 40, className = "" }: IconProps) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative grid grid-cols-2 grid-rows-2 place-items-center gap-0.5 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xs ${className}`}
      aria-hidden="true"
    >
      <GmailIcon size={Math.round(size * 0.36)} />
      <GoogleDriveIcon size={Math.round(size * 0.36)} />
      <GoogleCalendarIcon size={Math.round(size * 0.36)} />
      <svg width={Math.round(size * 0.34)} height={Math.round(size * 0.34)} viewBox="0 0 24 24" fill="none">
        <rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="#4285F4" />
        <path d="M8 9H16M8 13H16M8 17H13" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function GitHubIcon({ size = 32, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M24 6C14.058 6 6 14.058 6 24C6 31.958 11.158 38.7 18.308 41.084C19.208 41.248 19.538 40.694 19.538 40.218C19.538 39.79 19.522 38.656 19.514 37.152C14.508 38.24 13.452 34.74 13.452 34.74C12.634 32.662 11.454 32.108 11.454 32.108C9.824 30.994 11.578 31.016 11.578 31.016C13.382 31.142 14.33 32.868 14.33 32.868C15.932 35.614 18.536 34.82 19.57 34.36C19.732 33.198 20.196 32.406 20.71 31.958C16.712 31.504 12.508 29.96 12.508 23.058C12.508 21.092 13.21 19.486 14.362 18.226C14.176 17.772 13.558 15.94 14.538 13.462C14.538 13.462 16.052 12.978 19.498 15.31C20.936 14.91 22.478 14.71 24.01 14.702C25.542 14.71 27.084 14.91 28.524 15.31C31.968 12.978 33.48 13.462 33.48 13.462C34.462 15.94 33.844 17.772 33.658 18.226C34.812 19.486 35.51 21.092 35.51 23.058C35.51 29.978 31.298 31.498 27.288 31.944C27.934 32.5 28.51 33.596 28.51 35.274C28.51 37.68 28.488 39.618 28.488 40.218C28.488 40.698 28.812 41.258 29.726 41.082C36.846 38.696 42 31.956 42 24C42 14.058 33.942 6 24 6Z"
        fill="#18181B"
      />
    </svg>
  );
}

export function SlackIcon({ size = 32, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M13.5 28.5C11.567 28.5 10 26.933 10 25C10 23.067 11.567 21.5 13.5 21.5H17V25C17 26.933 15.433 28.5 13.5 28.5Z" fill="#E01E5A" />
      <path d="M13.5 31C15.433 31 17 32.567 17 34.5V40.5C17 42.433 15.433 44 13.5 44C11.567 44 10 42.433 10 40.5V34.5C10 32.567 11.567 31 13.5 31Z" fill="#E01E5A" />
      <path d="M19.5 13.5C19.5 11.567 21.067 10 23 10C24.933 10 26.5 11.567 26.5 13.5V17H23C21.067 17 19.5 15.433 19.5 13.5Z" fill="#36C5F0" />
      <path d="M7.5 17C5.567 17 4 15.433 4 13.5C4 11.567 5.567 10 7.5 10H13.5C15.433 10 17 11.567 17 13.5C17 15.433 15.433 17 13.5 17H7.5Z" fill="#36C5F0" />
      <path d="M34.5 19.5C36.433 19.5 38 21.067 38 23C38 24.933 36.433 26.5 34.5 26.5H31V23C31 21.067 32.567 19.5 34.5 19.5Z" fill="#2EB67D" />
      <path d="M34.5 17C32.567 17 31 15.433 31 13.5V7.5C31 5.567 32.567 4 34.5 4C36.433 4 38 5.567 38 7.5V13.5C38 15.433 36.433 17 34.5 17Z" fill="#2EB67D" />
      <path d="M28.5 34.5C28.5 36.433 26.933 38 25 38C23.067 38 21.5 36.433 21.5 34.5V31H25C26.933 31 28.5 32.567 28.5 34.5Z" fill="#ECB22E" />
      <path d="M40.5 31C42.433 31 44 32.567 44 34.5C44 36.433 42.433 38 40.5 38H34.5C32.567 38 31 36.433 31 34.5C31 32.567 32.567 31 34.5 31H40.5Z" fill="#ECB22E" />
    </svg>
  );
}

export function MicrosoftTeamsIcon({ size = 32, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <circle cx="35.5" cy="15.5" r="4" fill="#7B83EB" />
      <path d="M30 21H39.5C41.433 21 43 22.567 43 24.5V32C43 34.7614 40.7614 37 38 37H30V21Z" fill="#5059C9" />
      <circle cx="24" cy="13" r="5" fill="#7B83EB" />
      <path d="M15 20H32C34.2091 20 36 21.7909 36 24V34C36 37.866 32.866 41 29 41H18C14.134 41 11 37.866 11 34V24C11 21.7909 12.7909 20 15 20Z" fill="#7B83EB" />
      <rect x="6" y="15" width="20" height="20" rx="3.5" fill="#4B53BC" />
      <path d="M11.5 21H20.5V23.2H17.2V30.5H14.8V23.2H11.5V21Z" fill="#FFFFFF" />
    </svg>
  );
}

export function WhatsAppIcon({ size = 24, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path
        d="M24 6C14.059 6 6 13.82 6 23.467C6 26.863 6.999 30.03 8.72 32.707L6.5 41.5L15.63 39.124C18.17 40.486 21.006 41.233 24 41.233C33.941 41.233 42 33.413 42 23.767C42 14.12 33.941 6 24 6Z"
        fill="#25D366"
      />
      <path
        d="M31.9 28.4C31.48 28.19 29.42 27.18 29.03 27.04C28.65 26.9 28.37 26.83 28.09 27.25C27.81 27.67 27.01 28.61 26.76 28.89C26.52 29.17 26.27 29.2 25.85 28.99C25.43 28.78 24.08 28.34 22.48 26.91C21.23 25.8 20.39 24.42 20.15 24C19.9 23.58 20.12 23.36 20.33 23.15C20.52 22.96 20.75 22.66 20.96 22.41C21.17 22.17 21.24 21.99 21.38 21.71C21.52 21.43 21.45 21.19 21.35 20.98C21.24 20.77 20.41 18.71 20.06 17.87C19.72 17.06 19.37 17.17 19.12 17.15L18.32 17.14C18.04 17.14 17.59 17.24 17.2 17.66C16.82 18.08 15.74 19.09 15.74 21.15C15.74 23.21 17.24 25.2 17.45 25.48C17.66 25.76 20.4 30 24.6 31.81C25.6 32.24 26.38 32.5 26.99 32.69C27.99 33.01 28.91 32.96 29.63 32.85C30.43 32.73 32.11 31.84 32.46 30.86C32.81 29.88 32.81 29.04 32.7 28.86C32.6 28.68 32.32 28.61 31.9 28.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function BrandLogo({ provider, size = 36 }: { provider: string; size?: number }) {
  switch (provider) {
    case "google_workspace":
      return <GoogleWorkspaceIcon size={size} />;
    case "gmail":
      return <GmailIcon size={size} />;
    case "google_drive":
      return <GoogleDriveIcon size={size} />;
    case "google_calendar":
      return <GoogleCalendarIcon size={size} />;
    case "github":
      return <GitHubIcon size={size} />;
    case "slack":
      return <SlackIcon size={size} />;
    case "microsoft_teams":
      return <MicrosoftTeamsIcon size={size} />;
    case "whatsapp":
      return <WhatsAppIcon size={size} />;
    default:
      return <GitHubIcon size={size} />;
  }
}

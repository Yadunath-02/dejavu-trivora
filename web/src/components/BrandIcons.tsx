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

export function GoogleDocsIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M11 6H29L37 14V40C37 41.6569 35.6569 43 34 43H11C9.34315 43 8 41.6569 8 40V9C8 7.34315 9.34315 6 11 6Z" fill="#4285F4" />
      <path d="M29 6L37 14H31C29.8954 14 29 13.1046 29 12V6Z" fill="#A1C2FA" />
      <path d="M15 22H30M15 27.5H30M15 33H24" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function GoogleSheetsIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M11 6H29L37 14V40C37 41.6569 35.6569 43 34 43H11C9.34315 43 8 41.6569 8 40V9C8 7.34315 9.34315 6 11 6Z" fill="#0F9D58" />
      <path d="M29 6L37 14H31C29.8954 14 29 13.1046 29 12V6Z" fill="#87CEAC" />
      <rect x="14" y="21" width="17" height="14" rx="1.5" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M14 26H31M14 30.5H31M21 21V35" stroke="#FFFFFF" strokeWidth="1.8" />
    </svg>
  );
}

export function GoogleSlidesIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M11 6H29L37 14V40C37 41.6569 35.6569 43 34 43H11C9.34315 43 8 41.6569 8 40V9C8 7.34315 9.34315 6 11 6Z" fill="#F4B400" />
      <path d="M29 6L37 14H31C29.8954 14 29 13.1046 29 12V6Z" fill="#FCE293" />
      <rect x="14" y="21" width="17" height="13" rx="1.5" fill="#FFFFFF" />
      <rect x="17" y="24" width="11" height="7" rx="0.8" fill="#F4B400" />
    </svg>
  );
}

export function LinearIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill="#5E6AD2" />
      <path d="M12.5 28.5L19.5 35.5M10.8 22.8L25.2 37.2M13.2 17.2L30.8 34.8" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M18.5 12.5C24.8 9.8 32.4 11.8 36.2 17.8C39.2 22.6 38.8 28.8 35.4 33.2" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function JiraIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M39.5 22.8L25.2 8.5L24 7.3L13.2 18.1L8.5 22.8C7.8 23.5 7.8 24.5 8.5 25.2L18.3 35L24 40.7L34.8 29.9L35 29.7L39.5 25.2C40.2 24.5 40.2 23.5 39.5 22.8ZM24 28.4L19.6 24L24 19.6L28.4 24L24 28.4Z" fill="#2684FF" />
      <path d="M24 19.6C20.9 16.5 20.9 11.6 23.9 8.5L13.2 19.2L18.6 24.6L24 19.6Z" fill="#0052CC" />
      <path d="M28.4 24L24 28.4C27.1 31.5 27.1 36.5 24 39.6L34.8 28.8L28.4 24Z" fill="#0052CC" />
    </svg>
  );
}

export function SupabaseIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M26.6 40.5C25.5 41.9 23.2 41.1 23.2 39.3V26.5H37.8C39.9 26.5 41.1 28.9 39.8 30.6L26.6 40.5Z" fill="#3ECF8E" />
      <path d="M21.4 7.5C22.5 6.1 24.8 6.9 24.8 8.7V21.5H10.2C8.1 21.5 6.9 19.1 8.2 17.4L21.4 7.5Z" fill="#3ECF8E" opacity="0.85" />
    </svg>
  );
}

export function FirebaseIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M11 35.5L15.4 8.2C15.6 7 17.2 6.7 17.9 7.7L22.8 16.5L11 35.5Z" fill="#FFA000" />
      <path d="M11 35.5L26.4 20.1L22.8 16.5L11 35.5Z" fill="#F57C00" />
      <path d="M11 35.5L32.6 14.5C33.4 13.7 34.8 14.2 35 15.3L38 35.5L24.5 42.5L11 35.5Z" fill="#FFCA28" />
    </svg>
  );
}

export function NotionIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="8" y="8" width="32" height="32" rx="6" fill="#FFFFFF" stroke="#18181B" strokeWidth="2.2" />
      <path d="M16 33V16H20.2L28.5 27.5V16H32V33H27.9L19.5 21.3V33H16Z" fill="#18181B" />
    </svg>
  );
}

export function FigmaIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M18 19C14.6863 19 12 16.3137 12 13C12 9.68629 14.6863 7 18 7H24V19H18Z" fill="#F24E1E" />
      <path d="M24 7H30C33.3137 7 36 9.68629 36 13C36 16.3137 33.3137 19 30 19H24V7Z" fill="#FF7262" />
      <path d="M18 31C14.6863 31 12 28.3137 12 25C12 21.6863 14.6863 19 18 19H24V31H18Z" fill="#A259FF" />
      <path d="M18 43C14.6863 43 12 40.3137 12 37C12 33.6863 14.6863 31 18 31H24V37C24 40.3137 21.3137 43 18 43Z" fill="#0ACF83" />
      <circle cx="30" cy="25" r="6" fill="#1ABCFE" />
    </svg>
  );
}

export function CanvaIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill="#00C4CC" />
      <path
        d="M30.2 28.6C28.8 30.8 26.6 32.2 24 32.2C19.6 32.2 16.4 28.8 16.4 24.1C16.4 18.8 20.1 14.8 25.1 14.8C28.1 14.8 30.3 16.3 31.1 18.5C31.5 19.6 30.6 20.6 29.5 20.6C28.7 20.6 28.1 20.1 27.7 19.4C27.1 18.3 26.2 17.7 24.9 17.7C21.8 17.7 19.7 20.4 19.7 24C19.7 27.2 21.6 29.3 24.3 29.3C25.9 29.3 27.1 28.5 28 27.1C28.5 26.3 29.5 26 30.2 26.5C30.9 27 30.8 27.8 30.2 28.6Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function DropboxIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path d="M15.5 8L6 14.2L15.5 20.4L25 14.2L15.5 8Z" fill="#0061FF" />
      <path d="M32.5 8L23 14.2L32.5 20.4L42 14.2L32.5 8Z" fill="#0061FF" />
      <path d="M6 26.6L15.5 32.8L25 26.6L15.5 20.4L6 26.6Z" fill="#0061FF" />
      <path d="M42 26.6L32.5 20.4L23 26.6L32.5 32.8L42 26.6Z" fill="#0061FF" />
      <path d="M15.5 34.8L24 40.3L32.5 34.8L24 29.3L15.5 34.8Z" fill="#0061FF" />
    </svg>
  );
}

export function ZohoCrmIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="6" y="13" width="16" height="22" rx="4" fill="#E42527" />
      <rect x="16" y="10" width="16" height="25" rx="4" fill="#089949" />
      <rect x="26" y="13" width="16" height="22" rx="4" fill="#226DB4" />
      <path d="M18.5 24C18.5 20.9 20.9 18.5 24 18.5C25.8 18.5 27.3 19.3 28.3 20.6" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M28.3 27.4C27.3 28.7 25.8 29.5 24 29.5C20.9 29.5 18.5 27.1 18.5 24" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function ZohoDeskIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="7" y="9" width="34" height="30" rx="7" fill="#009E60" />
      <path d="M16 24C16 19.5817 19.5817 16 24 16C28.4183 16 32 19.5817 32 24" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="13.5" y="23" width="4.5" height="8" rx="2" fill="#FFFFFF" />
      <rect x="30" y="23" width="4.5" height="8" rx="2" fill="#FFFFFF" />
    </svg>
  );
}

export function CustomMcpIcon({ size = 28, className = "" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect x="7" y="7" width="34" height="34" rx="9" fill="#111111" />
      <path d="M18 19L13 24L18 29M30 19L35 24L30 29M26 16L22 32" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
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
    case "google_docs":
      return <GoogleDocsIcon size={size} />;
    case "google_sheets":
      return <GoogleSheetsIcon size={size} />;
    case "google_slides":
      return <GoogleSlidesIcon size={size} />;
    case "github":
      return <GitHubIcon size={size} />;
    case "linear":
      return <LinearIcon size={size} />;
    case "jira":
      return <JiraIcon size={size} />;
    case "supabase":
      return <SupabaseIcon size={size} />;
    case "firebase":
      return <FirebaseIcon size={size} />;
    case "notion":
      return <NotionIcon size={size} />;
    case "slack":
      return <SlackIcon size={size} />;
    case "microsoft_teams":
      return <MicrosoftTeamsIcon size={size} />;
    case "figma":
      return <FigmaIcon size={size} />;
    case "canva":
      return <CanvaIcon size={size} />;
    case "dropbox":
      return <DropboxIcon size={size} />;
    case "zoho_crm":
      return <ZohoCrmIcon size={size} />;
    case "zoho_desk":
      return <ZohoDeskIcon size={size} />;
    case "custom":
      return <CustomMcpIcon size={size} />;
    case "whatsapp":
      return <WhatsAppIcon size={size} />;
    default:
      return <CustomMcpIcon size={size} />;
  }
}

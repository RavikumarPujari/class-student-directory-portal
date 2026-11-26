export interface PortalKnowledgeSection {
  id: string;
  title: string;
  keywords: string[];
  content: string;
}

const PORTAL_KNOWLEDGE_SECTIONS: PortalKnowledgeSection[] = [
  {
    id: "navigation_dashboard",
    title: "Student Dashboard & Navigation",
    keywords: ["dashboard", "home", "sidebar", "navigation", "overview", "profile completion", "activity", "notifications"],
    content:
      "Student Dashboard (/dashboard): Displays your profile completion percentage, quick action shortcuts, active team card, recent notifications, and directory overview. Use the left sidebar or top header to switch between Dashboard (/dashboard), Student Directory (/directory), My Profile (/student/profile), My Teams (/student/teams/me), Invitations (/student/invitations), AI Assistant (/student/assistant), and Settings (/student/settings).",
  },
  {
    id: "student_directory",
    title: "Student Directory & Finding Classmates",
    keywords: ["directory", "classmates", "search", "filter", "usn", "section", "domain", "skills", "find students", "peers"],
    content:
      "Student Directory (/directory): Authenticated students can search classmates by name, USN, skills, or favorite domain, filter by section or domain, and sort by newest, name, or USN. Student profile cards display academic info, skills, and links (LinkedIn, GitHub, Portfolio) when provided.",
  },
  {
    id: "profile_settings",
    title: "My Profile & Account Settings",
    keywords: ["profile", "edit", "photo", "bio", "linkedin", "github", "portfolio", "settings", "password", "delete account", "otp", "verify"],
    content:
      "My Profile (/student/profile) & Settings (/student/settings): Students can update their name, branch, year, semester, section, phone, skills, favorite domain, bio, social links, and profile photo. USN and registered email are permanent identifiers after registration. Registration requires Gmail OTP verification (/register). Settings allows password updates and account management.",
  },
  {
    id: "teams_collaboration",
    title: "Teams, Matching, Invitations & Team Workspace",
    keywords: ["team", "teams", "create team", "invite", "invitation", "match", "roadmap", "ai mentor", "workspace", "chat", "join"],
    content:
      "Teams & Collaboration: Browse approved teams at Teams Directory (/student/teams/directory), create a new team at Create Team (/student/teams/create), and manage your teams at My Teams (/student/teams/me). Inside a Team Workspace (/student/teams/:teamId), members have live team chat, a Team AI Mentor, an AI project roadmap generator, and team leaders can use Match Students to invite classmates with complementary skills. Incoming invites appear under Invitations (/student/invitations) and trigger email & portal notifications.",
  },
  {
    id: "ai_assistant_privacy",
    title: "ClassDirectory AI Assistant Privacy",
    keywords: ["ai assistant", "chat history", "privacy", "conversations", "rename", "delete", "private"],
    content:
      "ClassDirectory AI Assistant (/student/assistant): Conversations are saved privately to your student account. Only you can view, rename, or delete your saved chat threads. The AI Assistant does not have database query access to other students' private records or administrative controls.",
  },
];

/**
 * Retrieves curated, static ClassDirectory portal documentation chunks matching the student's query.
 */
export function retrievePortalKnowledge(query: string): string | null {
  const q = query.toLowerCase();
  const isPortalQuery =
    q.includes("classdirectory") ||
    q.includes("portal") ||
    q.includes("directory") ||
    q.includes("team") ||
    q.includes("invite") ||
    q.includes("invitation") ||
    q.includes("profile") ||
    q.includes("usn") ||
    q.includes("dashboard") ||
    q.includes("otp") ||
    q.includes("setting");

  if (!isPortalQuery) {
    return null;
  }

  const scored = PORTAL_KNOWLEDGE_SECTIONS.map((section) => {
    const score = section.keywords.reduce(
      (acc, kw) => (q.includes(kw) ? acc + (kw.includes(" ") ? 2 : 1) : acc),
      0
    );
    return { section, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const selected =
    scored.length > 0 ? scored.map((s) => s.section) : PORTAL_KNOWLEDGE_SECTIONS.slice(0, 2);

  return selected.map((s) => `[${s.title}]\n${s.content}`).join("\n\n");
}

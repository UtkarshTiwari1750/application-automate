import path from "path";

export interface UserConfig {
  // Personal info
  fullName: string;
  email: string;
  phone: string;
  resumePath: string;
  portfolioWebsite: string;
  linkedinProfile: string;
  notePeriod: string;
  currentCtc: string;
  expectedCtc: string;

  // Job search
  keywords: string[];
  location: string;
  jobSearchUrl: string;

  // Limits
  maxApplications: number;
  maxStepsPerApplication: number;

  // Behavior
  minDelayMs: number;
  maxDelayMs: number;
  typingDelayMs: number;

  // Session
  sessionDir: string;
  logsDir: string;

  // Misc
  debugMode: boolean;
  headless: boolean;
  viewport: { width: number; height: number };

  school: string;
  city: string;
  degree: string;
  majorFieldOfStudy: string;
  iCurrentlyAttendThisInstitution: boolean;
  datesAttended: {
    from: {
      month: string;
      year: number;
    };
    to?: {
      month: string;
      year: number;
    };
  };

  additionalQuestions: {
    question: string;
    answer: string | number | boolean;
  }[];

  workExperience: {
    title: string;
    company: string;
    iCurrentlyWorkHere: boolean;
    dates: {
      from: {
        month: string;
        year: number;
      };
      to?: {
        month: string;
        year: number;
      };
    };
    city: string;
    description: string;
  }[];
}

export const DEFAULT_CONFIG: UserConfig = {
  fullName: "Utkarsh Tiwari",
  email: "utkarshtiwari1750@gmail.com",
  phone: "+91 9326169939",
  resumePath: path.resolve(__dirname, "../assets/resume.pdf"),
  portfolioWebsite: "https://utkarsh-tiwari.vercel.app/",
  linkedinProfile: "https://www.linkedin.com/in/utkarsh-tiwari-1a4b91256/",
  notePeriod: "21 days",
  currentCtc: "8,50,000",
  expectedCtc: "12,00,000",
  keywords: [
    "Software Engineer",
    "Backend Engineer",
    "Node.js",
    "TypeScript",
    "Frontend",
    "Full Stack",
  ],
  location: "Remote",
  jobSearchUrl:
    "https://www.linkedin.com/jobs/collections/easy-apply/?currentJobId=4407689737&discover=recommended&discoveryOrigin=JOBS_HOME_JYMBII",

  maxApplications: 5,
  maxStepsPerApplication: 5,

  minDelayMs: 2000,
  maxDelayMs: 5000,
  typingDelayMs: 80, // ms per character

  sessionDir: path.resolve(__dirname, "../session"),
  logsDir: path.resolve(__dirname, "../logs"),

  debugMode: false,
  headless: false,
  viewport: { width: 1440, height: 900 },

  // Education
  school: "University of Mumbai",
  city: "Mumbai, Maharashtra, India",
  degree: "Bachelor of Engineering - BE",
  majorFieldOfStudy: "Computer Engineering",
  iCurrentlyAttendThisInstitution: true,
  datesAttended: {
    from: {
      month: "July",
      year: 2022,
    },
  },

  // Additional Questions
  additionalQuestions: [
    {
      question:
        "Are you authorized to work in the United States?Are you authorized to work in the United States?",
      answer: "Yes",
    },
    {
      question: `Will you now or in the future require our company to file a petition or application for employment - based immigration status on your behalf to begin or continue employment with our company? If you currently have nonimmigrant status, for example F-1 or H-1, your answer to this question should be "yes."`,
      answer: "Yes",
    },
    {
      question:
        "Will you require a reasonable accommodation to complete the hiring process which may include technical testing, virtual and in-person style interviews?",
      answer: "No",
    },
    {
      question:
        "How many products have you built on your own or while leading a team? (it can be a platform, tool, website, or an app)",
      answer: 15,
    },
    {
      question:
        "How likely are you to launch your own start-up in the future? (Rate from 1-10, with 1 being unlikely and 10 being most likely)",
      answer: 6,
    },
    {
      question:
        "Do you have any experience building foundational AI technology, and/or have you trained/fine-tuned your own AI models?",
      answer: "Yes",
    },
    {
      question: "Have you completed the following level of education: Bachelor's Degree?",
      answer: "No",
    },
    {
      question:
        "Are you comfortable in working from office - 5 days a week ? Location - HSR Layout, Bangalore",
      answer: "Yes",
    },
    {
      question: "How soon can you start your new journey? (please mention in days)",
      answer: "21 days",
    },
  ],
  workExperience: [
    {
      title: "Software Developer Intern",
      company: "Adizen.ai",
      iCurrentlyWorkHere: true,
      dates: {
        from: { month: "November", year: 2025 },
      },
      city: "Mumbai, Maharashtra, India",
      description: `
◦ Led development of a production-grade client onboarding system for a healthcare platform,
implementing OTP-less phone authentication, therapist matching based on mental-health
questionnaires and appointment scheduling, using Next.js, NestJS, Prisma, and PostgreSQL.
◦ Resolved a critical production deployment failure on DigitalOcean caused by Prisma–database schema
drift, restoring backend services with zero downtime and ensuring data integrity.
◦ Built meeting management system aggregating AI-generated summaries, action items, and next steps
from Fathom AI.
    `,
    },

    {
      title: "Full Stack Developer Intern",
      company: "Neusort",
      iCurrentlyWorkHere: false,
      dates: {
        from: { month: "February", year: 2025 },
        to: { month: "November", year: 2025 },
      },
      city: "Mumbai, Maharashtra, India",
      description: `
◦ Built MediaSoup WebRTC signaling for realtime chatting, reducing signaling latency by 30% and
improving real-time sync for 1000+ concurrent users.
◦ Developed a Python-based CLI AI assistant that automated internal developer workflows, reducing
manual overhead by 40% and boosting engineering productivity.
◦ Built event-driven backend systems with Azure Functions + RabbitMQ, orchestrating 10K+ async
tasks/day, achieving 99.9% task completion reliability at scale.
    `,
    },

    {
      title: "Frontend Developer Intern",
      company: "Rallybase",
      iCurrentlyWorkHere: false,
      dates: {
        from: { month: "November", year: 2024 },
        to: { month: "February", year: 2025 },
      },
      city: "Mumbai, Maharashtra, India",
      description: `
◦ Integrated an AI chatbot and created a user action tracking system.
◦ Enhanced SEO and optimized frontend for improved user experience.
◦ Developed and published a Native Phone Number Input UI npm library for internal application usage.
    `,
    },

    {
      title: "Frontend Developer Intern",
      company: "Paxa Health",
      iCurrentlyWorkHere: false,
      dates: {
        from: { month: "July", year: 2024 },
        to: { month: "November", year: 2024 },
      },
      city: "Mumbai, Maharashtra, India",
      description: `
◦ Built interactive web pages using ReactJS, NextJS, and TypeScript, driving a 15% increase in site traffic.
◦ Performed unit testing of UI/UX components using Storybook in an isolated environment.
    `,
    },
  ],
};

/**
 * Merge CLI overrides into the default config.
 * CLI values take precedence over defaults.
 */
export function buildConfig(overrides: Partial<UserConfig> = {}): UserConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

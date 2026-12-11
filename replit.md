# Wildflower Schools Network Platform

## Overview

This project is a unified digital platform for the Wildflower Schools Network, a decentralized community of small, Montessori, teacher-led schools. Its main purpose is to provide a comprehensive application for teacher-leaders, staff, families, and administrators to manage school operations, student enrollment, communication, billing, and governance. The platform aims to streamline administrative tasks, enhance communication, and support the unique operational model of Wildflower schools. Key capabilities include user and role management, multi-school and classroom administration, family and child tracking, financial management (tuition, billing), communication tools, and a knowledge base.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Build Tool**: Vite
- **UI Framework**: Tailwind CSS with Radix UI components (shadcn/ui)
- **Routing**: Wouter for client-side routing
- **State Management**: TanStack React Query for server state management
- **Styling**: CSS-in-JS with CSS variables for theming, includes comprehensive viewmode-aware styling system with authentic Wildflower branding and dual-theme (desktop light, mobile dark) support.
- **Key Features**: Centralized data loading with client-side filtering (e.g., `useAppData`, `useClientFilters`), responsive design across all interfaces (mobile-first with desktop optimization), interactive animated app guide, comprehensive observations grid system with note and photo functionality, simplified classroom interface with tab-based navigation, enhanced mobile interfaces, multi-selection for classroom schedules.
- **Internationalization**: Comprehensive i18n system with full Spanish support and language switcher.

### Backend Architecture
- **Runtime**: Node.js with Express.js
- **Language**: TypeScript with ES modules
- **API Pattern**: RESTful API
- **Real-time Communication**: WebSocket support
- **Session Management**: Express sessions with PostgreSQL store
- **Core Features**: Complete user management system (invitation, deletion, role emulation), comprehensive child and family tracking (transportation, communication preferences, income verification, health/learning profiles), network school year and holiday management, classroom CRUD, comprehensive academic calendar system, classroom scheduling and program offerings, tuition plans and sliding scale pricing, survey-based role assignment system, temporal enrollment tracking with classroom-year combinations, FERPA-compliant enrollment-specific family messaging channels.
- **Role System**: 5-level hierarchical role system (database-driven with UUIDs), time-based role management with audit trail, multiple email address support per user.
- **Temporal Enrollment Model**: New data model supporting families and children moving across schools/classrooms over time with enrollment periods, classroom-year assignments for guides/teachers, and automated creation of school-specific family messaging channels for FERPA compliance.

### Data Storage Solutions
- **Primary Database**: PostgreSQL (configured for Neon serverless)
- **ORM**: Drizzle ORM with schema-first approach
- **Schema Location**: `/shared/schema.ts`
- **Migrations**: Managed through Drizzle Kit
- **Key Tables**: New temporal enrollment model includes `classroom_years`, `guide_assignments`, updated `enrollments` with family_id and classroom_year_id, updated `channels` with enrollment-specific messaging support

## External Dependencies

### Core Infrastructure
- **Database**: Neon PostgreSQL serverless
- **Authentication**: Replit OpenID Connect (OIDC) provider
- **Email Service**: SendGrid (for user invitations)

### UI & Styling
- **Component Library**: Radix UI primitives with shadcn/ui styling
- **Icons**: Font Awesome
- **Styling**: Tailwind CSS

### Development Tools
- **Build Tools**: Vite, TypeScript, PostCSS, Autoprefixer
- **UI Animations**: Framer Motion (for animated app guide)
- **Date Handling**: Google Calendar API (for accurate holiday dates)
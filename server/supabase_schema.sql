-- Enable UUID extension if not already enabled
create extension if not exists "uuid-ossp";

-- Users Table
create table if not exists users (
  id uuid primary key default uuid_generate_v4(),
  username text unique not null,
  password text not null,
  "discordId" text, 
  role text default 'student',
  major text,
  "createdAt" timestamptz default now()
);

-- Students Table
create table if not exists students (
  id uuid primary key default uuid_generate_v4(),
  "mentorId" text,
  name text not null,
  discord text,
  major text,
  "createdAt" timestamptz default now()
);

-- Questions Table
create table if not exists questions (
  id uuid primary key default uuid_generate_v4(),
  "mentorId" text,
  topic text,
  questions jsonb, -- Array of strings or objects
  "createdAt" timestamptz default now()
);

-- Sessions Table
create table if not exists sessions (
  id uuid primary key default uuid_generate_v4(),
  "mentorId" text,
  "groupName" text,
  "topicIds" jsonb, -- Array of IDs
  "topicNames" jsonb, -- Array of strings
  "topicName" text,
  questions jsonb, -- Array of question objects with context
  status text default 'active',
  "createdAt" timestamptz default now(),
  students jsonb -- Array of student objects with status, grades, etc.
);

-- Chats Table
create table if not exists chats (
  id uuid primary key default uuid_generate_v4(),
  "sessionId" uuid references sessions(id) on delete cascade,
  "studentId" text,
  messages jsonb default '[]',
  "createdAt" timestamptz default now(),
  "updatedAt" timestamptz default now()
);

-- Refresh Tokens Table
create table if not exists refresh_tokens (
  id uuid primary key default uuid_generate_v4(),
  "userId" uuid references users(id) on delete cascade,
  token text unique not null,
  "expiresAt" timestamptz not null,
  "isRevoked" boolean default false,
  "familyId" uuid default uuid_generate_v4(),
  "createdAt" timestamptz default now()
);


-- ── Column additions (idempotent) ──────────────────────────────────────────
-- Columns the application code uses, added after the initial schema. These
-- keep fresh deploys working without manual migration steps.

alter table users add column if not exists "firstName" text;
alter table users add column if not exists "lastName" text;
alter table users add column if not exists avatar_url text;
alter table users add column if not exists pld_day text;
alter table users add column if not exists pld_time text;

alter table students add column if not exists pld_day text;
alter table students add column if not exists pld_time text;
alter table students add column if not exists discord_verified boolean default false;

alter table questions add column if not exists major text default 'General';
alter table questions add column if not exists "sharedWith" jsonb default '[]';

alter table sessions add column if not exists major text;
alter table sessions add column if not exists scheduled_date timestamptz;
alter table sessions add column if not exists workshop_data jsonb default '{}';
alter table sessions add column if not exists notified boolean default false;

-- Indexes for hot lookup paths
create index if not exists idx_sessions_mentor on sessions("mentorId");
create index if not exists idx_students_mentor on students("mentorId");
create index if not exists idx_refresh_tokens_token on refresh_tokens(token);
create index if not exists idx_refresh_tokens_user on refresh_tokens("userId");

-- Announcements (system-wide or targeted notices)
create table if not exists announcements (
  id uuid primary key default uuid_generate_v4(),
  mentor_id uuid,
  mentor_name text,
  title text not null,
  message text not null,
  target text default 'all',
  "createdAt" timestamptz default now()
);

create table if not exists announcement_recipients (
  id uuid primary key default uuid_generate_v4(),
  announcement_id uuid references announcements(id) on delete cascade,
  student_discord text,
  student_name text
);

create index if not exists idx_announcement_recipients_discord on announcement_recipients(student_discord);

-- Majors lookup table
create table if not exists majors (
  id uuid primary key default uuid_generate_v4(),
  name text unique not null,
  "createdAt" timestamptz default now()
);


-- =====================================================================
-- Schema alignment migrations round 2 (idempotent) — columns the code
-- writes/reads still missing after the first migration block above.
-- =====================================================================

-- roster rows carry assessment fields written from the Students page
alter table students add column if not exists notes text default '';
alter table students add column if not exists grade integer;

-- session rows are touched on updates
alter table sessions add column if not exists "updatedAt" timestamptz default now();

import { Role } from '../../common/enums/role.enum';

export interface SeedUser {
  name: string;
  email: string;
  role: Role;
  bio: string | null;
}

/** 1 admin, 2 editors, 3 writers, 3 readers. Passwords come from SEED_PASSWORD. */
export const SEED_USERS: readonly SeedUser[] = [
  {
    name: 'Amara Okafor',
    email: 'admin@sonder.test',
    role: Role.ADMIN,
    bio: 'Runs the Sonder platform.',
  },
  {
    name: 'Elena Park',
    email: 'editor1@sonder.test',
    role: Role.EDITOR,
    bio: 'Section editor for technology and science.',
  },
  {
    name: 'Daniel Reyes',
    email: 'editor2@sonder.test',
    role: Role.EDITOR,
    bio: 'Section editor for culture and business.',
  },
  {
    name: 'Wren Hayes',
    email: 'writer1@sonder.test',
    role: Role.WRITER,
    bio: 'Writes about cities, transit and the people in them.',
  },
  {
    name: 'Samir Patel',
    email: 'writer2@sonder.test',
    role: Role.WRITER,
    bio: 'Covers software, AI and the tools people build with.',
  },
  {
    name: 'Noor Khan',
    email: 'writer3@sonder.test',
    role: Role.WRITER,
    bio: 'Essays on food, travel and small businesses.',
  },
  {
    name: 'Leo Martin',
    email: 'reader1@sonder.test',
    role: Role.READER,
    bio: null,
  },
  {
    name: 'Ivy Chen',
    email: 'reader2@sonder.test',
    role: Role.READER,
    bio: null,
  },
  {
    name: 'Omar Farouk',
    email: 'reader3@sonder.test',
    role: Role.READER,
    bio: null,
  },
];

export enum CommunityVisibility {
  PUBLIC = 'PUBLIC',
  PRIVATE = 'PRIVATE',
}

/** A person's role inside one community. Not the site-wide `Role`. */
export enum CommunityRole {
  ADMINISTRATOR = 'ADMINISTRATOR',
  MODERATOR = 'MODERATOR',
  MEMBER = 'MEMBER',
}

/** PENDING and BLOCKED are for private communities and member moderation (phase C3). */
export enum CommunityMemberStatus {
  ACTIVE = 'ACTIVE',
  PENDING = 'PENDING',
  BLOCKED = 'BLOCKED',
}

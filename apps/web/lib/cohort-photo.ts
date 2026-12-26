interface Photo {
  src: string;
  alt: string;
  position: string;
}

const PHOTOS: Record<string, Photo> = {
  TECH: { src: '/brand/cohort-tech.webp', alt: 'Two women in headscarves working at computers', position: 'center 28%' },
  DOCTORS: { src: '/brand/cohort-doctors.webp', alt: 'A doctor in a headscarf listening to a patient’s heartbeat', position: 'center 28%' },
  STUDENTS: { src: '/brand/cohort-students.webp', alt: 'Three friends in headscarves going over their notes in a park', position: 'center 60%' },
  OPEN: { src: '/brand/cohort-open.webp', alt: 'Three friends sitting together on a park bench', position: 'center 28%' },
};

const FALLBACK: Photo = { src: '/brand/cohort-travel.webp', alt: 'A woman in a green headscarf reading her phone at a desk', position: 'center top' };

export const cohortPhoto = (tag: string | null): Photo => PHOTOS[tag ?? 'OPEN'] ?? FALLBACK;

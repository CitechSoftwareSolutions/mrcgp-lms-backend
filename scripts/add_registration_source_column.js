require("dotenv").config();
const prisma = require("../src/config/db");

async function main() {
  console.log("Checking and altering students table...");
  await prisma.$executeRawUnsafe(`
    ALTER TABLE students 
    ADD COLUMN IF NOT EXISTS registration_source VARCHAR(50) DEFAULT 'SELF_REGISTERED';
  `);
  
  // Set all current students to SELF_REGISTERED if null
  await prisma.$executeRawUnsafe(`
    UPDATE students 
    SET registration_source = 'SELF_REGISTERED' 
    WHERE registration_source IS NULL;
  `);

  const cols = await prisma.$queryRawUnsafe(`
    SELECT column_name, data_type, column_default 
    FROM information_schema.columns 
    WHERE table_name = 'students' AND column_name = 'registration_source';
  `);
  console.log("Verified registration_source column:", cols);

  const students = await prisma.student.findMany({
    select: { studentId: true, studentCode: true, registrationSource: true }
  }).catch(() => {
    // If Prisma client not yet regenerated
    return prisma.$queryRawUnsafe("SELECT student_id, student_code, registration_source FROM students");
  });
  console.log("Current students registration source:", students);

  process.exit(0);
}

main().catch((err) => {
  console.error("Error adding column:", err);
  process.exit(1);
});

const nodemailer = require("nodemailer");
require("dotenv").config();

async function testGmail() {
  console.log("Connecting to Gmail SMTP:", process.env.SMTP_HOST, process.env.SMTP_USER);

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const verified = await transporter.verify();
  console.log("✅ Gmail SMTP Server Connection Verified:", verified);

  const info = await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: process.env.SMTP_USER,
    subject: "MRCGP LMS - Nodemailer Email Verified",
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #1e293b;">
        <h2 style="color: #006c49;">MRCGP LMS Email Service Connected</h2>
        <p>Congratulations! Your Gmail account (<strong>${process.env.SMTP_USER}</strong>) is now connected with Nodemailer.</p>
        <p>When you register students in the MRCGP LMS portal, they will automatically receive their login credentials from this email address.</p>
      </div>
    `,
  });

  console.log("✅ Live Test Email Delivered to Inbox! Message ID:", info.messageId);
}

testGmail().catch((err) => {
  console.error("❌ Gmail SMTP Error:", err);
});

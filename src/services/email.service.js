const nodemailer = require("nodemailer");
const { SMTP, FRONTEND_URL, NODE_ENV } = require("../config/env");

class EmailService {
  constructor() {
    this.transporter = null;
    this.isEthereal = false;
    this.initTransporter();
  }

  async initTransporter() {
    if (SMTP.SERVICE && SMTP.USER && SMTP.PASS) {
      const sanitizedPass = SMTP.SERVICE.toLowerCase() === "gmail" ? SMTP.PASS.replace(/\s+/g, "") : SMTP.PASS.trim();
      this.transporter = nodemailer.createTransport({
        service: SMTP.SERVICE,
        auth: {
          user: SMTP.USER.trim(),
          pass: sanitizedPass,
        },
      });
      console.log(`[EmailService] 🚀 SMTP Transporter configured with service: "${SMTP.SERVICE}" (User: ${SMTP.USER})`);
      this.verifyConnection();
    } else if (SMTP.HOST && SMTP.USER && SMTP.PASS) {
      this.transporter = nodemailer.createTransport({
        host: SMTP.HOST,
        port: SMTP.PORT,
        secure: SMTP.SECURE,
        auth: {
          user: SMTP.USER,
          pass: SMTP.PASS,
        },
        tls: {
          rejectUnauthorized: false,
        },
      });
      console.log(`[EmailService] 🚀 SMTP Transporter configured for ${SMTP.HOST}:${SMTP.PORT} (User: ${SMTP.USER})`);
      this.verifyConnection();
    } else {
      try {
        console.warn("[EmailService] ⚠️ No production SMTP configured in .env (SMTP_HOST / SMTP_USER / SMTP_PASS).");
        console.log("[EmailService] Generating Ethereal test inbox sandbox for development preview...");
        const testAccount = await nodemailer.createTestAccount();
        this.transporter = nodemailer.createTransport({
          host: "smtp.ethereal.email",
          port: 587,
          secure: false,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass,
          },
        });
        this.isEthereal = true;
        console.log(`[EmailService] 📬 Ethereal test sandbox active (${testAccount.user}). NOTE: Emails will NOT reach real recipient inboxes until valid SMTP credentials are set in .env.`);
      } catch (err) {
        console.warn("[EmailService] Could not create Ethereal test account:", err.message);
      }
    }
  }

  async verifyConnection() {
    if (!this.transporter) return;
    try {
      await this.transporter.verify();
      console.log("[EmailService] ✅ SMTP Connection verified successfully! Outgoing emails are ready to be delivered to real inboxes.");
    } catch (error) {
      console.error("[EmailService] ❌ SMTP Connection verification failed:", error.message);
      console.error("[EmailService] Please check your SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS (or Gmail App Password) in .env.");
    }
  }


  /**
   * Send Welcome Onboarding Email to newly created student
   * @param {Object} params
   * @param {string} params.to - Student email address
   * @param {string} params.fullName - Student full name
   * @param {string} params.studentCode - Student code (e.g. STU-12345)
   * @param {string} params.initialPassword - Plain text initial password
   * @param {string} [params.courseName] - Optional enrolled course name
   * @param {string} [params.batchName] - Optional enrolled batch name
   * @returns {Promise<{ sent: boolean, messageId?: string, previewUrl?: string }>}
   */
  async sendStudentWelcomeEmail({
    to,
    fullName,
    studentCode,
    initialPassword,
    courseName,
    batchName,
  }) {
    const queryParams = new URLSearchParams();
    if (to) queryParams.set("email", to);
    if (initialPassword) queryParams.set("initial", initialPassword);
    const queryString = queryParams.toString();
    const loginUrl = `${FRONTEND_URL}/login${queryString ? `?${queryString}` : ""}`;
    const fromAddress = SMTP.FROM || `MRCGP LMS <${SMTP.USER || "no-reply@mrcgplms.com"}>`;
    const subject = `Welcome to MRCGP LMS - Your Student Portal Access Details`;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to MRCGP LMS</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f6fcf9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f6fcf9; padding: 40px 15px;">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 18px; border: 1px solid #e2ece7; box-shadow: 0 10px 25px -5px rgba(0, 108, 73, 0.08); overflow: hidden;" cellspacing="0" cellpadding="0">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #006c49 0%, #084c37 100%); padding: 32px 30px; text-align: center;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
                    <p style="color: #d1fae5; font-size: 13px; margin: 6px 0 0 0; font-weight: 500;">Postgraduate Training & Assessment Portal</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 36px 32px 28px 32px;">
              <h2 style="color: #0f172a; font-size: 20px; font-weight: 600; margin: 0 0 14px 0;">Welcome, ${fullName}!</h2>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 24px 0;">
                Your student account has been successfully created. You can now access your enrolled courses, clinical modules, mock exams, and resources.
              </p>

              <!-- Credentials Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 1.5px solid #bbf7d0; border-radius: 12px; margin-bottom: 26px;">
                <tr>
                  <td style="padding: 20px 22px;">
                    <div style="font-size: 12px; font-weight: 700; color: #006c49; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 14px;">
                      Your Sign-In Credentials
                    </div>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; width: 130px; font-weight: 500;">Email:</td>
                        <td style="padding: 6px 0; color: #0f172a; font-size: 14px; font-weight: 600; font-family: monospace;">${to}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Temporary Password:</td>
                        <td style="padding: 6px 0; color: #006c49; font-size: 15px; font-weight: 700; font-family: monospace; background: #ffffff; padding: 4px 8px; border-radius: 6px; border: 1px dashed #86efac; display: inline-block;">${initialPassword}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Student ID:</td>
                        <td style="padding: 6px 0; color: #334155; font-size: 13px; font-weight: 600;">${studentCode}</td>
                      </tr>
                      ${
                        courseName
                          ? `<tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Enrolled Course:</td>
                        <td style="padding: 6px 0; color: #334155; font-size: 13px; font-weight: 600;">${courseName}${batchName ? ` (${batchName})` : ""}</td>
                      </tr>`
                          : ""
                      }
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="${loginUrl}" target="_blank" style="display: inline-block; background-color: #006c49; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 14px 34px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0, 108, 73, 0.28); transition: background-color 0.2s ease;">
                      Sign In to Student Portal
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Instructions / Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border-left: 3px solid #006c49; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0; color: #475569; font-size: 12px; line-height: 1.5;">
                      <strong>Security Tip:</strong> Please keep these credentials confidential. You will be able to update your password in your student account settings at any time.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 0;">
                If you need assistance logging in, please contact your course administrator.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 20px 32px; text-align: center;">
              <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
                &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
                This email was sent to ${to} for LMS account registration.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
Welcome to MRCGP LMS, ${fullName}!

Your student account has been created with the following sign-in credentials:

- Login Email: ${to}
- Initial Password: ${initialPassword}
- Student Code: ${studentCode}
${courseName ? `- Enrolled Course: ${courseName}\n` : ""}
Sign in here: ${loginUrl}

Please keep these credentials safe and change your password upon login.

Regards,
MRCGP LMS Administration Team
    `;

    // Ensure transporter is ready
    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to,
          replyTo: SMTP.USER || undefined,
          subject,
          text: textContent,
          html: htmlContent,
          headers: {
            "X-Priority": "3",
            "X-MSMail-Priority": "Normal",
            Importance: "Normal",
          },
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        if (this.isEthereal) {
          console.log(`📧 [Nodemailer] ⚠️ Ethereal Sandbox Mode: Welcome email mock-sent for: ${to}`);
          if (previewUrl) {
            console.log(`🔗 [Preview in Browser]: ${previewUrl}`);
          }
          console.log(`💡 To deliver to real recipient inboxes, configure SMTP credentials in .env`);
        } else {
          console.log(`📧 [Nodemailer] 🚀 LIVE Email delivered to: ${to} (MessageId: ${info.messageId})`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl, isPreview: this.isEthereal };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send welcome email to ${to}:`, err.message);
        return { sent: false, error: err.message };
      }
    }

    // Fallback console logger when no transporter exists
    console.log("--------------------------------------------------------------------------------");
    console.log(`📧 [Nodemailer Fallback] OUTGOING STUDENT WELCOME EMAIL`);
    console.log(`To        : ${to}`);
    console.log(`Subject   : ${subject}`);
    console.log(`Student   : ${fullName} (${studentCode})`);
    console.log(`Password  : ${initialPassword}`);
    console.log(`Login URL : ${loginUrl}`);
    console.log("--------------------------------------------------------------------------------");

    return { sent: false, error: "SMTP transporter not initialized" };
  }


  /**
   * Send Password Reset Email
   * @param {Object} params
   * @param {string} params.to - User email address
   * @param {string} params.fullName - User full name
   * @param {string} params.resetUrl - Full password reset URL with token
   * @param {number} [params.expiresInMins=60] - Expiration time in minutes
   * @returns {Promise<{ sent: boolean, messageId?: string, previewUrl?: string }>}
   */
  async sendPasswordResetEmail({ to, fullName, resetUrl, expiresInMins = 60 }) {
    const subject = `MRCGP LMS - Password Reset Request`;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your MRCGP LMS Password</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f6fcf9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f6fcf9; padding: 40px 15px;">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 18px; border: 1px solid #e2ece7; box-shadow: 0 10px 25px -5px rgba(0, 108, 73, 0.08); overflow: hidden;" cellspacing="0" cellpadding="0">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #006c49 0%, #084c37 100%); padding: 32px 30px; text-align: center;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <div style="display: inline-block; background: rgba(255, 255, 255, 0.15); border-radius: 50%; padding: 12px; margin-bottom: 12px;">
                      <span style="font-size: 28px; line-height: 1;">🔐</span>
                    </div>
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
                    <p style="color: #d1fae5; font-size: 13px; margin: 6px 0 0 0; font-weight: 500;">Password Reset Request</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 36px 32px 28px 32px;">
              <h2 style="color: #0f172a; font-size: 20px; font-weight: 600; margin: 0 0 14px 0;">Hello ${fullName || "there"},</h2>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0;">
                We received a request to reset the password associated with your MRCGP LMS account (<strong>${to}</strong>).
              </p>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 26px 0;">
                To choose a new password, please click the button below. This link will expire in <strong>${expiresInMins} minutes</strong> for security reasons.
              </p>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="${resetUrl}" target="_blank" style="display: inline-block; background-color: #006c49; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 14px 36px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0, 108, 73, 0.28); transition: background-color 0.2s ease;">
                      Reset My Password &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Alternative Link -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0 0 6px 0; color: #64748b; font-size: 12px; font-weight: 600;">Button not working? Copy and paste this URL into your browser:</p>
                    <p style="margin: 0; color: #006c49; font-size: 12px; font-family: monospace; word-break: break-all;">
                      ${resetUrl}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fefce8; border-left: 3px solid #eab308; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 20px;">
                <tr>
                  <td>
                    <p style="margin: 0; color: #854d0e; font-size: 12px; line-height: 1.5;">
                      <strong>Didn't request this?</strong> If you didn't ask to reset your password, you can safely ignore this email. Your current password remains secure.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 0;">
                Warm regards,<br>
                <strong>MRCGP LMS Security Team</strong>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 20px 32px; text-align: center;">
              <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
                &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
                This automated security email was sent to ${to}.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
Hello ${fullName || "there"},

We received a request to reset the password for your MRCGP LMS account (${to}).

To reset your password, please click the link below (valid for ${expiresInMins} minutes):
${resetUrl}

If you didn't request a password reset, you can safely ignore this email.

Regards,
MRCGP LMS Security Team
    `;

    const fromAddress = SMTP.FROM || `MRCGP LMS <${SMTP.USER || "no-reply@mrcgplms.com"}>`;
    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to,
          replyTo: SMTP.USER || undefined,
          subject,
          text: textContent,
          html: htmlContent,
          headers: {
            "X-Priority": "3",
            "X-MSMail-Priority": "Normal",
            Importance: "Normal",
          },
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        if (this.isEthereal) {
          console.log(`📧 [Nodemailer] ⚠️ Ethereal Sandbox Mode: Password reset email mock-sent for: ${to}`);
          if (previewUrl) {
            console.log(`🔗 [Preview in Browser]: ${previewUrl}`);
          }
        } else {
          console.log(`📧 [Nodemailer] 🚀 LIVE Password reset email delivered to: ${to} (MessageId: ${info.messageId})`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl, isPreview: this.isEthereal };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send password reset email to ${to}:`, err.message);
        return { sent: false, error: err.message };
      }
    }

    // Fallback console logger
    console.log("--------------------------------------------------------------------------------");
    console.log(`📧 [Nodemailer Fallback] OUTGOING PASSWORD RESET EMAIL`);
    console.log(`To        : ${to}`);
    console.log(`Subject   : ${subject}`);
    console.log(`Reset URL : ${resetUrl}`);
    console.log("--------------------------------------------------------------------------------");
    return { sent: false, error: "SMTP transporter not initialized" };
  }

  /**
   * Send Password Reset OTP Email
   * @param {Object} params
   * @param {string} params.to - User email address
   * @param {string} params.fullName - User full name
   * @param {string} params.otpCode - 6-digit OTP code
   * @param {number} [params.expiresInMins=10] - Expiration in minutes
   * @returns {Promise<{ sent: boolean, messageId?: string, previewUrl?: string }>}
   */
  async sendPasswordResetOtpEmail({ to, fullName, otpCode, expiresInMins = 10 }) {
    const subject = `MRCGP LMS - Your Verification Code: ${otpCode}`;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Verification Code - MRCGP LMS</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f6fcf9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f6fcf9; padding: 40px 15px;">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="100%" style="max-width: 540px; background-color: #ffffff; border-radius: 18px; border: 1px solid #e2ece7; box-shadow: 0 10px 25px -5px rgba(0, 108, 73, 0.08); overflow: hidden;" cellspacing="0" cellpadding="0">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #006c49 0%, #084c37 100%); padding: 30px 28px; text-align: center;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center">
                    <div style="display: inline-block; background: rgba(255, 255, 255, 0.15); border-radius: 50%; padding: 10px; margin-bottom: 10px;">
                      <span style="font-size: 26px; line-height: 1;">🔐</span>
                    </div>
                    <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
                    <p style="color: #d1fae5; font-size: 13px; margin: 4px 0 0 0; font-weight: 500;">Password Reset Verification Code</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 34px 30px 26px 30px;">
              <h2 style="color: #0f172a; font-size: 19px; font-weight: 600; margin: 0 0 12px 0;">Hello ${fullName || "there"},</h2>
              <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 22px 0;">
                We received a request to reset your password for your MRCGP LMS account (<strong>${to}</strong>). Enter the verification code below in your browser:
              </p>

              <!-- OTP Code Display Card -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 2px dashed #006c49; border-radius: 14px; margin-bottom: 24px;">
                <tr>
                  <td align="center" style="padding: 24px 20px;">
                    <div style="font-size: 11px; font-weight: 700; color: #006c49; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px;">
                      Verification Code
                    </div>
                    <div style="font-size: 36px; font-weight: 800; color: #006c49; letter-spacing: 10px; font-family: monospace; line-height: 1.1;">
                      ${otpCode}
                    </div>
                    <div style="font-size: 12px; color: #64748b; margin-top: 10px; font-weight: 500;">
                      ⏱ Valid for the next <strong>${expiresInMins} minutes</strong>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fefce8; border-left: 3px solid #eab308; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 22px;">
                <tr>
                  <td>
                    <p style="margin: 0; color: #854d0e; font-size: 12px; line-height: 1.5;">
                      <strong>Security Tip:</strong> Never share this code with anyone. MRCGP LMS staff will never ask you for your verification code.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 0;">
                If you did not request this code, you can safely ignore this email. Your password will remain unchanged.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 18px 28px; text-align: center;">
              <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
                &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
                This automated verification email was sent to ${to}.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
Hello ${fullName || "there"},

Your MRCGP LMS verification code is: ${otpCode}

This code is valid for ${expiresInMins} minutes.

If you didn't request a password reset, you can safely ignore this email.

Regards,
MRCGP LMS Security Team
    `;

    const fromAddress = SMTP.FROM || `MRCGP LMS <${SMTP.USER || "no-reply@mrcgplms.com"}>`;
    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to,
          replyTo: SMTP.USER || undefined,
          subject,
          text: textContent,
          html: htmlContent,
          headers: {
            "X-Priority": "3",
            "X-MSMail-Priority": "Normal",
            Importance: "Normal",
          },
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        if (this.isEthereal) {
          console.log(`📧 [Nodemailer] ⚠️ Ethereal Sandbox Mode: OTP email mock-sent for: ${to}`);
          if (previewUrl) {
            console.log(`🔗 [Preview in Browser]: ${previewUrl}`);
          }
        } else {
          console.log(`📧 [Nodemailer] 🚀 LIVE OTP email delivered to: ${to} (MessageId: ${info.messageId}, Code: ${otpCode})`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl, isPreview: this.isEthereal };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send OTP email to ${to}:`, err.message);
        return { sent: false, error: err.message };
      }
    }

    return { sent: false, error: "SMTP transporter not initialized" };
  }

  /**
   * Send notification to the student's OLD email address when their email is updated
   * @param {Object} params
   * @param {string} params.oldEmail
   * @param {string} params.newEmail
   * @param {string} params.fullName
   * @param {string} [params.studentCode]
   * @returns {Promise<{ sent: boolean, messageId?: string, previewUrl?: string }>}
   */
  async sendStudentEmailChangedNotificationToOldEmail({
    oldEmail,
    newEmail,
    fullName,
    studentCode,
  }) {
    const fromAddress = SMTP.FROM || `MRCGP LMS <${SMTP.USER || "no-reply@mrcgplms.com"}>`;
    const subject = `Security Notice: Email Address Changed for Your MRCGP LMS Account`;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px 12px; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2ece7;">
    <!-- Header -->
    <tr>
      <td style="background-color: #006c49; background: linear-gradient(135deg, #006c49 0%, #00422b 100%); padding: 32px 30px; text-align: center;">
        <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
        <p style="color: #d1fae5; font-size: 13px; margin: 6px 0 0 0; font-weight: 500;">Account Security Notification</p>
      </td>
    </tr>

    <!-- Body -->
    <tr>
      <td style="padding: 32px 30px 24px 30px;">
        <h2 style="color: #0f172a; font-size: 18px; font-weight: 600; margin: 0 0 12px 0;">Hello ${fullName || "Candidate"},</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0;">
          The email address associated with your MRCGP LMS candidate account ${studentCode ? `(<strong>${studentCode}</strong>)` : ""} has been updated by an administrator.
        </p>

        <!-- Change Details Card -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 22px;">
          <tr>
            <td style="padding: 16px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding: 4px 0; color: #64748b; font-size: 12px; width: 120px;">Previous Email:</td>
                  <td style="padding: 4px 0; color: #334155; font-size: 13px; font-weight: 600; text-decoration: line-through;">${oldEmail}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #64748b; font-size: 12px;">New Active Email:</td>
                  <td style="padding: 4px 0; color: #006c49; font-size: 13px; font-weight: 700;">${newEmail}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #64748b; font-size: 12px;">Effective Date:</td>
                  <td style="padding: 4px 0; color: #334155; font-size: 12px; font-weight: 500;">${new Date().toUTCString()}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <p style="color: #475569; font-size: 13px; line-height: 1.6; margin: 0 0 20px 0;">
          Going forward, all portal notifications and sign-in activities will be directed to <strong>${newEmail}</strong>. This previous email address can no longer be used for logging in.
        </p>

        <!-- Security Notice -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fefce8; border-left: 3px solid #eab308; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 16px;">
          <tr>
            <td>
              <p style="margin: 0; color: #854d0e; font-size: 12px; line-height: 1.5;">
                <strong>Did not authorize this change?</strong> If you did not request or recognize this update, please contact the MRCGP LMS Administrator or support immediately.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 18px 28px; text-align: center;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
          &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
          This is an automated security advisory sent to ${oldEmail}.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
Hello ${fullName || "Candidate"},

The email address associated with your MRCGP LMS candidate account has been updated:
- Previous Email: ${oldEmail}
- New Active Email: ${newEmail}

Going forward, you can sign in to the portal using ${newEmail} and your existing password.

If you did not authorize this change, please contact the LMS Administrator immediately.

Regards,
MRCGP LMS Support Team
    `;

    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to: oldEmail,
          subject,
          text: textContent,
          html: htmlContent,
        });
        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
        console.log(`📧 [EmailService] 🚀 Email-change security notice sent to OLD address: ${oldEmail}`);
        return { sent: true, messageId: info.messageId, previewUrl };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send change notice to old email ${oldEmail}:`, err.message);
        return { sent: false, error: err.message };
      }
    }

    return { sent: false, error: "SMTP transporter not initialized" };
  }

  /**
   * Send confirmation and login instructions to the student's NEW email address
   * @param {Object} params
   * @param {string} params.newEmail
   * @param {string} params.oldEmail
   * @param {string} params.fullName
   * @param {string} [params.studentCode]
   * @returns {Promise<{ sent: boolean, messageId?: string, previewUrl?: string }>}
   */
  async sendStudentEmailChangedNotificationToNewEmail({
    newEmail,
    oldEmail,
    fullName,
    studentCode,
  }) {
    const loginUrl = `${FRONTEND_URL}/login`;
    const fromAddress = SMTP.FROM || `MRCGP LMS <${SMTP.USER || "no-reply@mrcgplms.com"}>`;
    const subject = `Your MRCGP LMS Account Email Has Been Updated`;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px 12px; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2ece7;">
    <!-- Header -->
    <tr>
      <td style="background-color: #006c49; background: linear-gradient(135deg, #006c49 0%, #00422b 100%); padding: 32px 30px; text-align: center;">
        <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
        <p style="color: #d1fae5; font-size: 13px; margin: 6px 0 0 0; font-weight: 500;">Email Address Successfully Updated</p>
      </td>
    </tr>

    <!-- Body -->
    <tr>
      <td style="padding: 32px 30px 24px 30px;">
        <h2 style="color: #0f172a; font-size: 18px; font-weight: 600; margin: 0 0 12px 0;">Hello ${fullName || "Candidate"},</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0;">
          The email address for your MRCGP LMS student account ${studentCode ? `(<strong>${studentCode}</strong>)` : ""} has been updated to <strong>${newEmail}</strong>.
        </p>

        <!-- Credentials Box -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; margin-bottom: 24px;">
          <tr>
            <td style="padding: 20px;">
              <div style="font-size: 11px; font-weight: 700; color: #006c49; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 10px;">
                Updated Sign-In Details
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding: 4px 0; color: #475569; font-size: 13px; width: 120px;">Username / Email:</td>
                  <td style="padding: 4px 0; color: #0f172a; font-size: 13px; font-weight: 700;">${newEmail}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #475569; font-size: 13px;">Password:</td>
                  <td style="padding: 4px 0; color: #0f172a; font-size: 13px; font-weight: 600;">(Use your existing password)</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #475569; font-size: 13px;">Login Portal:</td>
                  <td style="padding: 4px 0; color: #006c49; font-size: 13px; font-weight: 600;">${loginUrl}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- CTA Button -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 22px;">
          <tr>
            <td align="center">
              <a href="${loginUrl}" style="display: inline-block; background-color: #006c49; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 32px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,108,73,0.25);">
                Log In with New Email &rarr;
              </a>
            </td>
          </tr>
        </table>

        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0;">
          Tip: You can change your password anytime after logging in via Account Settings.
        </p>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 18px 28px; text-align: center;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
          &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
          This notification was sent to ${newEmail}.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const textContent = `
Hello ${fullName || "Candidate"},

Your MRCGP LMS email address has been updated to: ${newEmail}

You can now sign in using this new email and your existing password at:
${loginUrl}

Regards,
MRCGP LMS Support Team
    `;

    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to: newEmail,
          subject,
          text: textContent,
          html: htmlContent,
        });
        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
        console.log(`📧 [EmailService] 🚀 Email-change confirmation sent to NEW address: ${newEmail}`);
        return { sent: true, messageId: info.messageId, previewUrl };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send confirmation to new email ${newEmail}:`, err.message);
        return { sent: false, error: err.message };
      }
    }

    return { sent: false, error: "SMTP transporter not initialized" };
  }
}

module.exports = new EmailService();

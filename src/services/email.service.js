const nodemailer = require("nodemailer");
const { SMTP, FRONTEND_URL, NODE_ENV } = require("../config/env");

class EmailService {
  constructor() {
    this.transporter = null;
    this.isEthereal = false;
    this.initTransporter();
  }

  async initTransporter() {
    if (SMTP.HOST && SMTP.USER && SMTP.PASS) {
      this.transporter = nodemailer.createTransport({
        host: SMTP.HOST,
        port: SMTP.PORT,
        secure: SMTP.SECURE,
        auth: {
          user: SMTP.USER,
          pass: SMTP.PASS,
        },
      });
      console.log(`[EmailService] ✅ SMTP Transporter active for ${SMTP.HOST}:${SMTP.PORT}`);
    } else {
      try {
        console.log("[EmailService] No production SMTP configured. Creating automatic Nodemailer test account (Ethereal)...");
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
        console.log(`[EmailService] 📬 Nodemailer test account ready (${testAccount.user})`);
      } catch (err) {
        console.warn("[EmailService] Could not create Ethereal test account:", err.message);
      }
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
    const encodedEmail = encodeURIComponent(to);
    const encodedPassword = encodeURIComponent(initialPassword);
    const loginUrl = `${FRONTEND_URL}/login?email=${encodedEmail}&initial=${encodedPassword}`;
    const subject = `Welcome to MRCGP LMS - Your Account Credentials`;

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
                    <div style="display: inline-block; background: rgba(255, 255, 255, 0.15); border-radius: 50%; padding: 12px; margin-bottom: 12px;">
                      <span style="font-size: 28px; line-height: 1;">🩺</span>
                    </div>
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: -0.5px;">MRCGP LMS</h1>
                    <p style="color: #d1fae5; font-size: 13px; margin: 6px 0 0 0; font-weight: 500;">General Practice Postgraduate Training & Assessment Portal</p>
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
                Your student account has been successfully created by the administration team. You now have full access to your enrolled courses, clinical modules, mock exam question banks, and learning analytics.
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
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; width: 130px; font-weight: 500;">Login Email:</td>
                        <td style="padding: 6px 0; color: #0f172a; font-size: 14px; font-weight: 600; font-family: monospace;">${to}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Initial Password:</td>
                        <td style="padding: 6px 0; color: #006c49; font-size: 15px; font-weight: 700; font-family: monospace; background: #ffffff; padding: 4px 8px; border-radius: 6px; border: 1px dashed #86efac; display: inline-block;">${initialPassword}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 500;">Student ID Code:</td>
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
                      Sign In to Your Learning Portal &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Instructions / Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border-left: 3px solid #006c49; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0; color: #475569; font-size: 12px; line-height: 1.5;">
                      <strong>Security Tip:</strong> Please keep these credentials confidential. You can update your password at any time from your student account settings after your initial login.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 0;">
                If you experience any issues logging in, please reply directly to this email or contact your course administrator.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #fafbfc; border-top: 1px solid #e2ece7; padding: 20px 32px; text-align: center;">
              <p style="color: #94a3b8; font-size: 11px; margin: 0; line-height: 1.4;">
                &copy; ${new Date().getFullYear()} MRCGP LMS Platform. All rights reserved.<br>
                This automated message contains confidential account access credentials.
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

Please keep these credentials safe and change your password upon first login.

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
          from: SMTP.FROM || "MRCGP LMS <no-reply@mrcgplms.com>",
          to,
          subject,
          text: textContent,
          html: htmlContent,
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        console.log(`📧 [Nodemailer] ✅ Email delivered to: ${to} (MessageId: ${info.messageId})`);
        if (previewUrl) {
          console.log(`🔗 [Nodemailer Preview Link]: ${previewUrl}`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send email to ${to}:`, err.message);
      }
    }

    // Fallback console logger
    console.log("--------------------------------------------------------------------------------");
    console.log(`📧 [Nodemailer Fallback] OUTGOING STUDENT WELCOME EMAIL`);
    console.log(`To        : ${to}`);
    console.log(`Subject   : ${subject}`);
    console.log(`Student   : ${fullName} (${studentCode})`);
    console.log(`Password  : ${initialPassword}`);
    console.log(`Login URL : ${loginUrl}`);
    console.log("--------------------------------------------------------------------------------");

    return { sent: true, isPreview: true };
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

    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: SMTP.FROM || "MRCGP LMS <no-reply@mrcgplms.com>",
          to,
          subject,
          text: textContent,
          html: htmlContent,
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        console.log(`📧 [Nodemailer] ✅ Password reset email delivered to: ${to} (MessageId: ${info.messageId})`);
        if (previewUrl) {
          console.log(`🔗 [Nodemailer Preview Link]: ${previewUrl}`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send password reset email to ${to}:`, err.message);
      }
    }

    // Fallback console logger
    console.log("--------------------------------------------------------------------------------");
    console.log(`📧 [Nodemailer Fallback] OUTGOING PASSWORD RESET EMAIL`);
    console.log(`To        : ${to}`);
    console.log(`Subject   : ${subject}`);
    console.log(`Reset URL : ${resetUrl}`);
    return { sent: true, isPreview: true };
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

    if (!this.transporter) {
      await this.initTransporter();
    }

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: SMTP.FROM || "MRCGP LMS <no-reply@mrcgplms.com>",
          to,
          subject,
          text: textContent,
          html: htmlContent,
        });

        const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;

        console.log("--------------------------------------------------------------------------------");
        console.log(`📧 [Nodemailer] ✅ OTP email delivered to: ${to} (MessageId: ${info.messageId}, Code: ${otpCode})`);
        if (previewUrl) {
          console.log(`🔗 [Nodemailer Preview Link]: ${previewUrl}`);
        }
        console.log("--------------------------------------------------------------------------------");

        return { sent: true, messageId: info.messageId, previewUrl };
      } catch (err) {
        console.error(`[EmailService] ❌ Failed to send OTP email to ${to}:`, err.message);
      }
    }

    // Fallback console logger
    console.log("--------------------------------------------------------------------------------");
    console.log(`📧 [Nodemailer Fallback] OUTGOING PASSWORD RESET OTP EMAIL`);
    console.log(`To        : ${to}`);
    console.log(`OTP Code  : ${otpCode}`);
    console.log("--------------------------------------------------------------------------------");

    return { sent: true, isPreview: true };
  }
}

module.exports = new EmailService();

import sgMail from '@sendgrid/mail';
import dotenv from 'dotenv';

dotenv.config(); 

const FROM_EMAIL = process.env.SMTP_FROM || process.env.SENDGRID_FROM; 
const FROM_NAME = process.env.SMTP_FROM_NAME || process.env.SENDGRID_FROM_NAME || 'Chat App';

const API_KEY = process.env.SENDGRID_API_KEY || process.env.SMTP_PASS;

if (!API_KEY) {
  throw new Error('Missing SENDGRID_API_KEY (or SMTP_PASS) in backend/.env');
}
if (!FROM_EMAIL) {
  throw new Error('Missing FROM address. Set SMTP_FROM or SENDGRID_FROM in backend/.env');
}

sgMail.setApiKey(API_KEY);

export async function verifyEmailTransport() {
  return true;
}


export async function sendVerificationEmail(to, code) {
  const msg = {
    to,
    from: { email: FROM_EMAIL, name: FROM_NAME },
    subject: 'Your verification code',
    text: `Your verification code is: ${code}`,
    html: `
      <p>Your verification code is:</p>
      <h2>${code}</h2>
      <p>This code will expire in 10 minutes.</p>
    `
  };

  try {
    const [response] = await sgMail.send(msg);
    console.log('📧 Verification email sent via SendGrid API. Status:', response.statusCode);
  } catch (error) {
    console.error('❌ Error sending verification email:', error);
    if (error.response) {
      console.error(error.response.body);
    }
  }
}

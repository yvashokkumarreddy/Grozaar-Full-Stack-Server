import { Resend } from 'resend';
import dotenv from 'dotenv';
dotenv.config();


const resend = new Resend(process.env.RESEND_API);

const sendEmail = async ({sendTo,subject,html})=>{
    try{
        const { data, error } = await resend.emails.send({
            from: 'Grozaar <onboarding@resend.dev>',
            to: sendTo,
            subject: subject,
            html: html,
          });
          if (error) {
            return console.error({ error });
          }

          return data;
    }catch(e){
        console.error("Email send failed:", e)
    }
}

export default sendEmail;
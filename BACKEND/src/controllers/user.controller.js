import {asyncHandler} from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import {User} from "../models/user.model.js"
import jwt from "jsonwebtoken"
import nodemailer from "nodemailer"
import bcrypt from "bcrypt";


const generateAccessAndReferenceToken=async (userId)=>{
    try {
        const user =await User.findById(userId)
        if (!user) throw new ApiError(404, "User not found")
        const accessToken=user.generateAccessToken()
        const refreshToken=user.generateRefreshToken()

        user.refreshToken=refreshToken
        await user.save({validateBeforeSave:false})

        return {accessToken,refreshToken}
    } catch (error) {
        throw new ApiError(500,"Something Went Wrong while generating the tokens")
    }
}



const signUpUser =asyncHandler(async (req,res)=>{
    const { name, email, password, branch, year, skills = [] } = req.body;
    if (![name, email, password, branch, year].every((field) => String(field ?? "").trim())) {
        throw new ApiError(400,"All fields are required")
    }
    if (typeof password !== "string" || password.length < 8) {
        throw new ApiError(400, "Your password must be at least 8 characters long.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const collegeDomain="ietlucknow.ac.in"
    if(!normalizedEmail.endsWith(`@${collegeDomain}`)){
        throw new ApiError(400,"Please use your IET Lucknow college email address.");
    }

    if (!Number.isInteger(Number(year)) || Number(year) < 1 || Number(year) > 4) {
        throw new ApiError(400, "Year must be between 1 and 4.");
    }
    if (!Array.isArray(skills)) {
        throw new ApiError(400, "Skills must be a list.");
    }
    const emailUser = process.env.EMAIL_USER?.trim();
    const emailPass = process.env.EMAIL_PASS?.replace(/\s/g, "");
    if (!emailUser || !emailPass) {
        throw new ApiError(503, "Registration email is not configured. Set EMAIL_USER and EMAIL_PASS in BACKEND/.env.");
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailUser)) {
        throw new ApiError(503, "EMAIL_USER must be a valid sender email address.");
    }
    const verificationSecret = process.env.VERIFICATION_TOKEN_SECRET || process.env.JWT_SECRET;
    if (!verificationSecret) {
        throw new ApiError(503, "Set VERIFICATION_TOKEN_SECRET or JWT_SECRET in BACKEND/.env.");
    }

    const existedUser=await User.findOne({email: normalizedEmail});
    if(existedUser){
        throw new ApiError(400, "Email Id is already registered")
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const token = jwt.sign({
        email: normalizedEmail,
        name: name.trim(),
        passwordHash,
        branch: branch.trim(),
        year: Number(year),
        skills,
    }, verificationSecret, { expiresIn: "15m" });

    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
        user: emailUser,
        pass: emailPass,
        },
    });



    const apiBaseUrl = process.env.API_BASE_URL || `http://localhost:${Number(process.env.PORT) || 8000}`;
    const verifyUrl = `${apiBaseUrl}/api/v1/users/verify-email?token=${encodeURIComponent(token)}`;

    try {
        await transporter.sendMail({
            to: normalizedEmail,
            subject: "Verify your college email",
            html: `<p>Click <a href="${verifyUrl}">here</a> to verify your CampusConnect account.</p>`,
        });
    } catch (error) {
        console.error("Signup email delivery failed:", {
            code: error.code,
            responseCode: error.responseCode,
            command: error.command,
        });
        if (error.code === "EAUTH" || error.responseCode === 535) {
            throw new ApiError(502, "Gmail rejected the sender credentials. Use the correct Gmail address and its Google App Password.");
        }
        if (["ETIMEDOUT", "ECONNECTION", "ESOCKET"].includes(error.code)) {
            throw new ApiError(502, "Could not connect to Gmail SMTP. Check your network or firewall and try again.");
        }
        throw new ApiError(502, "Could not send the verification email. Check the Gmail address and app password in BACKEND/.env.");
    }

    return res.status(200).json(
        new ApiResponse(200,{}, "Verification Link Has Been Sent To Your College Email")
    )

})

const registerUser=asyncHandler(async (req,res)=>{
    const { token } = req.query;
    if (!token) throw new ApiError(400, "Verification token is missing.");
    const verificationSecret = process.env.VERIFICATION_TOKEN_SECRET || process.env.JWT_SECRET;
    if (!verificationSecret) throw new ApiError(503, "Email verification is not configured.");
    let decoded;
    try {
        decoded = jwt.verify(token, verificationSecret);
    } catch {
        throw new ApiError(400, "This verification link is invalid or expired. Please sign up again.");
    }

    const { email,name,passwordHash,branch,year,skills } = decoded;

    const existingUser= await User.findOne({email})

    if(existingUser){
        throw new ApiError(400,"Email already exists ")
    }


    const user = new User({ email, password: passwordHash, name, branch, year, skills });
    user.$locals.passwordIsHashed = true;
    await user.save();
    return res.status(200).type("html").send(
        "<h1 style='font-size:28px;color:#4F46E5'>CampusConnect email verified successfully. You can now sign in.</h1>"
    );

})

const loginUser = asyncHandler(async(req,res)=>{

    const email = req.body.email?.trim().toLowerCase();
    const { password } = req.body;

    if(!email || !password){
        throw new ApiError(400,"Email and password are required.")
    }

    const user =await User.findOne({email})

    if(!user){
        throw new ApiError(404, "User does not exist")
    }

    const isPasswordValid =await user.comparePassword(password)

    if(!isPasswordValid){
        throw new ApiError(401,"Invalid User Credentials")
    }

    const {accessToken,refreshToken}=await generateAccessAndReferenceToken(user._id)

    const loggedInUser=await User.findById(user._id).select("-password -refreshToken")
    
    const options={
        httpOnly:true,
        secure: false,
        sameSite: "lax"
    }


    return res
    .status(200)
    .cookie("accessToken",accessToken,options)
    .cookie("refreshToken",refreshToken,options)
    .json(
        new ApiResponse(
            200,
            {
                user:loggedInUser,accessToken,refreshToken
            },
            "User logged in successfully"
        )
    )





})


const logoutUser = asyncHandler(async(req,res)=>{
    await User.findByIdAndUpdate(
        req.user._id,
        {
            $set:{
                refreshToken:undefined
            }
        },
        {
            new:true
        }
    )
    const options={
        httpOnly:true,
        secure: false,
        sameSite: "lax"
    }

    return res
    .status(200)
    .clearCookie("accessToken",options)
    .clearCookie("refreshToken",options)
    .json(new ApiResponse(200,{},"User logged out successfully"))


    
})

const refreshAccessToken=asyncHandler(async(req,res)=>{
    const incomingRefreshToken = req.cookies.refreshToken || req.body.refreshToken
    if(!incomingRefreshToken){
        throw new ApiError(401,"unauthorized request")
    }

    try {
        const decodedToken = jwt.verify(
            incomingRefreshToken,
            process.env.REFRESH_TOKEN_SECRET || process.env.JWT_SECRET
        )
    
        const user=await User.findById(decodedToken?._id)
        if(!user){
            throw new ApiError(401,"Invalid refresh token")
        }
    
        if(incomingRefreshToken !== user?.refreshToken){
            throw new ApiError(401,"refresh token is expired or used")
        }
    
        const options={
            httpOnly:true,
            secure:false,
            sameSite: "lax"
        }
        const {accessToken,refreshToken:newRefreshToken}=await generateAccessAndReferenceToken(user._id)
    
        return res
        .status(200)
        .cookie("accessToken",accessToken,options)
        .cookie("refreshToken",newRefreshToken,options)
        .json(
            new ApiResponse(
                200,
                {accessToken,refreshToken:newRefreshToken},
                "Access Token Refreshed Successfully"
    
            )
        )
    } catch (error) {
        throw new ApiError(401,error?.message ||"invalid refresh token" )
        
    }
})

const getUser=asyncHandler(async(req,res)=>{
    const users=req.user;

    if(users){
        return res
        .status(200)
        .json(
                new ApiResponse(
                    200,
                    users,
                    "User Fetched Successfully"
                )
            )
    }
    else{
        throw new ApiError(400,"User Not Found")
    }
})





export {signUpUser,registerUser,loginUser,logoutUser,refreshAccessToken,getUser}

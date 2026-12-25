
import { Router } from "express";

import {
    createUser,
    getUsers,
    getUserById,
    updateUser,
    deleteUser
} from "../controllers/user.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeAdmin } from "../middlewares/role.middleware.js";
import { receiveProfilePhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { passwordChangeLimiter, signUpLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";
import { changeMyPassword, disableMyTwoFactor, enableMyTwoFactor, getMyProfile, linkMyGoogleAccount, regenerateMyRecoveryCodes, startMyTwoFactorSetup, unlinkMyGoogleAccount, updateMyProfile, uploadMyProfilePhoto } from "../controllers/profile.controller.js";
import { getMyCardOrders, getMyDashboards } from "../controllers/accountDashboard.controller.js";
import { getMyShippingAddress, saveMyShippingAddress } from "../controllers/shippingAddress.controller.js";

const router = Router();

// Public route
router.post("/signup", signUpLimiter, createUser);

// Signed-in user's own account profile
router.get("/profile", authenticate, getMyProfile);
router.patch("/profile", authenticate, updateMyProfile);
router.patch("/profile/password", authenticate, passwordChangeLimiter, changeMyPassword);
router.post("/profile/two-factor/setup", authenticate, passwordChangeLimiter, startMyTwoFactorSetup);
router.post("/profile/two-factor/enable", authenticate, passwordChangeLimiter, enableMyTwoFactor);
router.post("/profile/two-factor/disable", authenticate, passwordChangeLimiter, disableMyTwoFactor);
router.post("/profile/two-factor/recovery-codes/regenerate", authenticate, passwordChangeLimiter, regenerateMyRecoveryCodes);
router.post("/profile/photo", authenticate, uploadLimiter, receiveProfilePhotoUpload, uploadMyProfilePhoto);
router.post("/profile/google/link", authenticate, passwordChangeLimiter, linkMyGoogleAccount);
router.delete("/profile/google/unlink", authenticate, passwordChangeLimiter, unlinkMyGoogleAccount);
router.get("/dashboards", authenticate, getMyDashboards);
router.get("/card-orders", authenticate, getMyCardOrders);
router.get("/shipping-address", authenticate, getMyShippingAddress);
router.put("/shipping-address", authenticate, saveMyShippingAddress);

// Admin routes
router.get("/get", authenticate, authorizeAdmin, getUsers);
router.delete("/delete/:id", authenticate, authorizeAdmin, deleteUser);

// Authenticated routes
router.get("/get/:id", authenticate, getUserById);
router.put("/update/:id", authenticate, updateUser);

export default router;

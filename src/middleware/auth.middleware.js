const jwt = require("jsonwebtoken");
const { JWT_ACCESS_SECRET } = require("../config/env");

function authenticate(req, res, next) {
	const authorization = req.get("authorization");
	const [scheme, token] = authorization ? authorization.split(" ") : [];

	if (scheme !== "Bearer" || !token) {
		return res.status(401).json({
			status: "fail",
			message: "Bearer token is required",
		});
	}

	if (!JWT_ACCESS_SECRET) {
		return next(new Error("JWT_ACCESS_SECRET is not configured"));
	}

	try {
		req.user = jwt.verify(token, JWT_ACCESS_SECRET);
		return next();
	} catch (error) {
		return res.status(401).json({
			status: "fail",
			message: "Invalid or expired token",
		});
	}
}

function authorize(...roles) {
	const allowedRoles = roles.map((role) => role.toUpperCase());

	return (req, res, next) => {
		const userRole = typeof req.user?.role === "string" ? req.user.role.toUpperCase() : "";

		if (!allowedRoles.includes(userRole)) {
			return res.status(403).json({
				status: "fail",
				message: "You do not have permission to access this resource",
			});
		}

		return next();
	};
}

module.exports = { authenticate, authorize };
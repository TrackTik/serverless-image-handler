// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import fs from "fs";
import { mockS3Commands, mockContext } from "./mock";

import { handler } from "../index";
import {
  ImageHandlerError,
  ImageHandlerEvent,
  ImageHandlerExecutionResult,
  S3GetObjectEvent,
  StatusCodes,
} from "../lib";
// eslint-disable-next-line import/no-unresolved
import { Context } from "aws-lambda";

describe("index", () => {
  // Arrange
  process.env.SOURCE_BUCKETS = "source-bucket";
  const OLD_ENV = process.env;

  // Mock for SdkStream body
  // JPEG magic bytes (FF D8 FF) followed by sample content
  const mockImage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("SampleImageContent\n")]);
  const mockImageBody = {
    transformToByteArray: async () => new Uint8Array(mockImage),
    transformToString: async (encoding) => mockImage.toString(encoding || "utf-8"),
  };
  const mockFallbackImageBuffer = Buffer.from("SampleFallbackImageContent\n");
  const mockFallbackImage = {
    transformToByteArray: async () => new Uint8Array(mockFallbackImageBuffer),
    transformToString: async (encoding) => mockFallbackImageBuffer.toString(encoding || "utf-8"),
  };

  const commonMetadata = {
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET",
    "Content-Type": "image/jpeg",
    StatusCode: "200",
    "X-Content-Type-Options": "nosniff",
  };

  beforeEach(() => {
    // reset all mockS3Commands mocks
    Object.values(mockS3Commands).forEach((mock) => {
      mock.mockReset();
    });
    process.env = { ...OLD_ENV };
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it("should return the image when there is no error using RestAPI handler", async () => {
    // Mock
    mockS3Commands.getObject.mockResolvedValue({ Body: mockImageBody, ContentType: "image/jpeg" });

    // Arrange
    const event: ImageHandlerEvent = { path: "/test.jpg" };

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.OK,
      isBase64Encoded: true,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Content-Type": "image/jpeg",
        Expires: undefined,
        "Cache-Control": "max-age=31536000,public",
        "Last-Modified": undefined,
        "X-Content-Type-Options": "nosniff",
      },
      body: mockImage.toString("base64"),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return the image when there is no error using S3 Object Lambda handler", async () => {
    process.env.ENABLE_S3_OBJECT_LAMBDA = "Yes";
    // Mock
    mockS3Commands.getObject.mockResolvedValueOnce({ Body: mockImageBody, ContentType: "image/jpeg" });
    mockS3Commands.writeGetObjectResponse.mockResolvedValueOnce({ status: 200, Body: undefined });
    mockContext.getRemainingTimeInMillis.mockImplementationOnce(() => 60000);
    // Arrange
    const event: S3GetObjectEvent = {
      getObjectContext: {
        outputRoute: "testOutputRoute",
        outputToken: "testOutputToken",
      },
      userRequest: {
        url: "example.com/image/test.jpg",
        headers: { Host: "example.com" },
      },
    };

    // Act
    const result = await handler(event, mockContext as unknown as Context);

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(undefined);
    expect(mockS3Commands.writeGetObjectResponse).toHaveBeenCalledWith({
      Body: mockImage,
      RequestRoute: event.getObjectContext.outputRoute,
      RequestToken: event.getObjectContext.outputToken,
      CacheControl: "max-age=31536000,public",
      Metadata: {
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET",
        "Content-Type": "image/jpeg",
        StatusCode: "200",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  it("should return timeout error when s3 object lambda duration is exceeded", async () => {
    process.env.ENABLE_S3_OBJECT_LAMBDA = "Yes";
    // Mock
    mockS3Commands.getObject.mockImplementationOnce(() => {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({ Body: mockImageBody, ContentType: "image/jpeg" });
        }, 100);
      });
    });
    mockS3Commands.writeGetObjectResponse.mockResolvedValue({ status: 200, Body: undefined });
    mockContext.getRemainingTimeInMillis.mockImplementationOnce(() => 1000);
    // Arrange
    const event: S3GetObjectEvent = {
      getObjectContext: {
        outputRoute: "testOutputRoute",
        outputToken: "testOutputToken",
      },
      userRequest: {
        url: "example.com/image/test.jpg",
        headers: { Host: "example.com" },
      },
    };

    // Act
    const result = await handler(event, mockContext as unknown as Context);

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(undefined);
    expect(mockS3Commands.writeGetObjectResponse).toHaveBeenCalledWith({
      Body: '{"status":503,"code":"TimeoutException","message":"Image processing timed out."}',
      RequestRoute: event.getObjectContext.outputRoute,
      RequestToken: event.getObjectContext.outputToken,
      CacheControl: "max-age=600,public",
      Metadata: {
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET",
        "Content-Type": "application/json",
        StatusCode: "503",
      },
    });
  });

  it("should return the image with custom headers when custom headers are provided", async () => {
    // Mock
    mockS3Commands.getObject.mockResolvedValue({ Body: mockImageBody, ContentType: "image/jpeg" });

    // Arrange
    const event: ImageHandlerEvent = {
      path: "/eyJidWNrZXQiOiJzb3VyY2UtYnVja2V0Iiwia2V5IjoidGVzdC5qcGciLCJoZWFkZXJzIjp7IkN1c3RvbS1IZWFkZXIiOiJDdXN0b21WYWx1ZSJ9fQ==",
    };

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.OK,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Content-Type": "image/jpeg",
        Expires: undefined,
        "Cache-Control": "max-age=31536000,public",
        "Last-Modified": undefined,
        "X-Content-Type-Options": "nosniff",
        "Custom-Header": "CustomValue",
      },
      body: mockImage.toString("base64"),
      isBase64Encoded: true,
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return the image when the request is from ALB", async () => {
    // Mock
    mockS3Commands.getObject.mockResolvedValueOnce({ Body: mockImageBody, ContentType: "image/jpeg" });

    // Arrange
    const event: ImageHandlerEvent = {
      path: "/test.jpg",
      requestContext: {
        elb: {},
      },
    };

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.OK,
      isBase64Encoded: true,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Content-Type": "image/jpeg",
        Expires: undefined,
        "Cache-Control": "max-age=31536000,public",
        "Last-Modified": undefined,
        "X-Content-Type-Options": "nosniff",
      },
      body: mockImage.toString("base64"),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return an error JSON when an error occurs", async () => {
    // Arrange
    const event: ImageHandlerEvent = { path: "/test.jpg" };
    // Mock
    mockS3Commands.getObject.mockRejectedValueOnce(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "NoSuchKey error happened.")
    );

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.NOT_FOUND,
        code: "NoSuchKey",
        message: "The image does not exist or the request may not be base64 encoded properly.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return 400 error when sharp is passed invalid image format", async () => {
    // Arrange
    const event: ImageHandlerEvent = {
      path: "eyJidWNrZXQiOiJzb3VyY2UtYnVja2V0Iiwia2V5IjoidGVzdC5qcGciLCJlZGl0cyI6eyJ3cm9uZ0ZpbHRlciI6dHJ1ZX19",
    };

    // Mock
    mockS3Commands.getObject.mockResolvedValueOnce({ Body: mockImageBody, ContentType: "image/jpeg" });

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.BAD_REQUEST,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.BAD_REQUEST,
        code: "InstantiationError",
        message: "Input image could not be instantiated. Please choose a valid image.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return the default fallback image when an error occurs if the default fallback image is enabled", async () => {
    // Arrange
    process.env.ENABLE_DEFAULT_FALLBACK_IMAGE = "Yes";
    process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "fallback-image-bucket";
    process.env.DEFAULT_FALLBACK_IMAGE_KEY = "fallback-image.png";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";
    const event: ImageHandlerEvent = { path: "/test.jpg" };

    // Mock
    mockS3Commands.getObject
      .mockRejectedValueOnce(new ImageHandlerError(StatusCodes.INTERNAL_SERVER_ERROR, "UnknownError", null))
      .mockResolvedValueOnce({
        Body: mockFallbackImage,
        ContentType: "image/png",
      });

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: true,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "image/png",
        "Cache-Control": "max-age=31536000,public",
      },
      body: mockFallbackImageBuffer.toString("base64"),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(1, {
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(2, {
      Bucket: "fallback-image-bucket",
      Key: "fallback-image.png",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return the cache-control header supplied on fallback image when an error occurs if the default fallback image is enabled", async () => {
    // Arrange
    process.env.ENABLE_DEFAULT_FALLBACK_IMAGE = "Yes";
    process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "fallback-image-bucket";
    process.env.DEFAULT_FALLBACK_IMAGE_KEY = "fallback-image.png";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";

    // {key: "test.jpg", headers: {Cache-Control: "max-age=11,public"}}
    const event: ImageHandlerEvent = {
      path: "ewoia2V5IjogInRlc3QuanBnIiwKImhlYWRlcnMiOiB7CiJDYWNoZS1Db250cm9sIjoibWF4LWFnZT0xMSxwdWJsaWMiCn0KfQ==",
    };

    // Mock
    mockS3Commands.getObject
      .mockRejectedValueOnce(new ImageHandlerError(StatusCodes.INTERNAL_SERVER_ERROR, "UnknownError", null))
      .mockResolvedValueOnce({
        Body: mockFallbackImage,
        ContentType: "image/png",
        CacheControl: "max-age=12,public",
      });

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: true,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "image/png",
        "Cache-Control": "max-age=12,public",
        "Last-Modified": undefined,
      },
      body: mockFallbackImageBuffer.toString("base64"),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(1, {
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(2, {
      Bucket: "fallback-image-bucket",
      Key: "fallback-image.png",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return the cache-control header attached to image when an error occurs if the default fallback image is enabled and the request does not contain the header", async () => {
    // Arrange
    process.env.ENABLE_DEFAULT_FALLBACK_IMAGE = "Yes";
    process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "fallback-image-bucket";
    process.env.DEFAULT_FALLBACK_IMAGE_KEY = "fallback-image.png";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";

    const event: ImageHandlerEvent = {
      path: "ewoia2V5IjogInRlc3QuanBnIiwKImhlYWRlcnMiOiB7CiJDYWNoZS1Db250cm9sIjoibWF4LWFnZT0xMSxwdWJsaWMiCn0KfQ==",
    };

    // Mock
    mockS3Commands.getObject
      .mockRejectedValueOnce(new ImageHandlerError(StatusCodes.INTERNAL_SERVER_ERROR, "UnknownError", null))
      .mockResolvedValueOnce({
        Body: mockFallbackImage,
        ContentType: "image/png",
      });

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: true,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "image/png",
        "Cache-Control": "max-age=11,public",
        "Last-Modified": undefined,
      },
      body: mockFallbackImageBuffer.toString("base64"),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(1, {
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(2, {
      Bucket: "fallback-image-bucket",
      Key: "fallback-image.png",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return an error JSON when getting the default fallback image fails if the default fallback image is enabled", async () => {
    // Arrange
    process.env.ENABLE_DEFAULT_FALLBACK_IMAGE = "Yes";
    process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "fallback-image-bucket";
    process.env.DEFAULT_FALLBACK_IMAGE_KEY = "fallback-image.png";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";

    const event: ImageHandlerEvent = {
      path: "/test.jpg",
    };

    // Mock
    mockS3Commands.getObject.mockRejectedValueOnce(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "NoSuchKey error happened.")
    );

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.NOT_FOUND,
        code: "NoSuchKey",
        message: "The image does not exist or the request may not be base64 encoded properly.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(1, {
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(mockS3Commands.getObject).toHaveBeenNthCalledWith(2, {
      Bucket: "fallback-image-bucket",
      Key: "fallback-image.png",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return an error JSON when the default fallback image key is not provided if the default fallback image is enabled", async () => {
    // Arrange
    process.env.DEFAULT_FALLBACK_IMAGE_KEY = "";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";
    const event: ImageHandlerEvent = { path: "/test.jpg" };

    // Mock
    mockS3Commands.getObject.mockRejectedValueOnce(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "NoSuchKey error happened.")
    );

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.NOT_FOUND,
        code: "NoSuchKey",
        message: "The image does not exist or the request may not be base64 encoded properly.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return an error JSON when the default fallback image bucket is not provided if the default fallback image is enabled", async () => {
    // Arrange
    process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "";
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";
    const event: ImageHandlerEvent = { path: "/test.jpg" };

    // Mock
    mockS3Commands.getObject.mockRejectedValueOnce(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "NoSuchKey error happened.")
    );

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.NOT_FOUND,
        code: "NoSuchKey",
        message: "The image does not exist or the request may not be base64 encoded properly.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("Should return an error JSON when ALB request is failed", async () => {
    // Arrange
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";
    const event: ImageHandlerEvent = {
      path: "/test.jpg",
      requestContext: {
        elb: {},
      },
    };

    // Mock
    mockS3Commands.getObject.mockRejectedValueOnce(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "NoSuchKey error happened.")
    );

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.NOT_FOUND,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.NOT_FOUND,
        code: "NoSuchKey",
        message: "The image does not exist or the request may not be base64 encoded properly.",
      }),
    };

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "source-bucket",
      Key: "test.jpg",
    });
    expect(result).toEqual(expectedResult);
  });

  it("should return an error JSON with the expected message when one or both overlay image dimensions are greater than the base image dimensions", async () => {
    process.env.CORS_ENABLED = "Yes";
    process.env.CORS_ORIGIN = "*";
    const imageRequest = {
      bucket: "source-bucket",
      key: "transparent-5x5.png",
      edits: { overlayWith: { bucket: "source-bucket", key: "transparent-10x10.png" } },
      headers: { "Custom-Header": "Custom header test", "Cache-Control": "max-age:1,public" },
    };
    const encStr = Buffer.from(JSON.stringify(imageRequest)).toString("base64");
    const event: ImageHandlerEvent = {
      path: `${encStr}`,
    };
    const overlayImage = fs.readFileSync("./test/image/transparent-10x10.jpeg");
    const baseImage = fs.readFileSync("./test/image/transparent-5x5.jpeg");

    // Mock
    mockS3Commands.getObject.mockImplementation((data) => {
      return Promise.resolve({
        Body:
          data.Key === "transparent-10x10.png"
            ? { transformToByteArray: async () => new Uint8Array(overlayImage) }
            : { transformToByteArray: async () => new Uint8Array(baseImage) },
      });
    });

    // Act
    const result = await handler(event);
    const expectedResult = {
      statusCode: StatusCodes.BAD_REQUEST,
      isBase64Encoded: false,
      headers: {
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: StatusCodes.BAD_REQUEST,
        code: "BadRequest",
        message: `Image to overlay must have same dimensions or smaller`,
      }),
    };
    expect(result).toEqual(expectedResult);
  });

  const writeGetObjectAssertion = (
    event: S3GetObjectEvent,
    cacheControl: string | RegExp,
    additionalMetadata: {} = {}
  ) => {
    expect(mockS3Commands.writeGetObjectResponse).toHaveBeenCalledWith({
      Body: mockImage,
      RequestRoute: event.getObjectContext.outputRoute,
      RequestToken: event.getObjectContext.outputToken,
      CacheControl: cacheControl,
      Metadata: { ...commonMetadata, ...additionalMetadata },
    });
  };

  it("should return the image with properly encoded headers when custom headers are provided to S3 OL implementation", async () => {
    // Mock
    const imageRequest = { bucket: "source-bucket", key: "test.jpg", headers: { "Custom-Header": "CustomValue\n" } };
    const event = setupObjectLambdaB64EncodedTest(imageRequest);

    // Act
    await handler(event, mockContext as unknown as Context);

    // Assert
    writeGetObjectAssertion(event, "max-age=31536000,public", { "Custom-Header": "CustomValue%0A" });
  });

  it("should allow overwriting of CacheControl header when expires is not provided", async () => {
    // Mock
    const imageRequest = {
      bucket: "source-bucket",
      key: "test.jpg",
      headers: { "Cache-Control": "max-age=50,public" },
    };
    const event = setupObjectLambdaB64EncodedTest(imageRequest);

    // Act
    await handler(event, mockContext as unknown as Context);

    // Assert
    writeGetObjectAssertion(event, "max-age=50,public");
  });

  it("should disallow overwriting of CacheControl header when expires is provided", async () => {
    // Mock
    const imageRequest = {
      bucket: "source-bucket",
      key: "test.jpg",
      headers: { "Cache-Control": "max-age=50,public" },
    };
    const event = setupObjectLambdaB64EncodedTest(imageRequest);
    const validDate = new Date();
    validDate.setSeconds(validDate.getSeconds() + 5);
    const validDateString = validDate.toISOString().replace(/-/g, "").replace(/:/g, "").slice(0, 15) + "Z";
    event.userRequest.url = `${event.userRequest.url}?expires=${validDateString}`;

    // Act
    await handler(event, mockContext as unknown as Context);

    // Assert
    writeGetObjectAssertion(event, expect.stringMatching(/^max-age=[0-5],public$/));
  });

  describe("key and content validation", () => {
    const encode = (request: object) => Buffer.from(JSON.stringify(request)).toString("base64");
    const errorHeaders = {
      "Access-Control-Allow-Methods": "GET",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Credentials": "true",
      "Content-Type": "application/json",
    };

    it.each([
      { name: "an empty key", request: { key: "" } },
      { name: "an empty key with a bucket", request: { bucket: "source-bucket", key: "" } },
      { name: "a CSV key", request: { bucket: "source-bucket", key: "a/report.csv" } },
      { name: "a PDF key with no edits", request: { bucket: "source-bucket", key: "a/doc.pdf" } },
    ])("should return 400 and not call S3 for $name", async ({ request }) => {
      // Act
      const result = await handler({ path: `/${encode(request)}` });

      // Assert
      expect(mockS3Commands.getObject).not.toHaveBeenCalled();
      expect(result).toEqual({
        statusCode: StatusCodes.BAD_REQUEST,
        isBase64Encoded: false,
        headers: errorHeaders,
        body: JSON.stringify({
          status: StatusCodes.BAD_REQUEST,
          code: "ImageKey::InvalidKey",
          message:
            "The image key is not valid. Please provide the key of a supported image file (jpg/jpeg/jfif, png, tiff/tif, webp, svg, gif, avif).",
        }),
      });
    });

    it("should return the fallback image with 400 for a CSV key if the default fallback image is enabled", async () => {
      // Arrange
      process.env.ENABLE_DEFAULT_FALLBACK_IMAGE = "Yes";
      process.env.DEFAULT_FALLBACK_IMAGE_BUCKET = "fallback-image-bucket";
      process.env.DEFAULT_FALLBACK_IMAGE_KEY = "fallback-image.png";
      mockS3Commands.getObject.mockResolvedValueOnce({ Body: mockFallbackImage, ContentType: "image/png" });

      // Act
      const result = await handler({ path: `/${encode({ bucket: "source-bucket", key: "a/report.csv" })}` });

      // Assert
      expect(mockS3Commands.getObject).toHaveBeenCalledTimes(1);
      expect(mockS3Commands.getObject).toHaveBeenCalledWith({
        Bucket: "fallback-image-bucket",
        Key: "fallback-image.png",
      });
      expect(result).toMatchObject({
        statusCode: StatusCodes.BAD_REQUEST,
        body: mockFallbackImageBuffer.toString("base64"),
      });
    });

    it("should return 404 for CSV content behind a .png key", async () => {
      // Arrange
      const csv = Buffer.from("id,name\n1,Jane\n");
      mockS3Commands.getObject.mockResolvedValueOnce({
        Body: { transformToByteArray: async () => new Uint8Array(csv) },
        ContentType: "text/csv",
      });

      // Act
      const result = await handler({ path: `/${encode({ bucket: "source-bucket", key: "a/report.png" })}` });

      // Assert
      expect(result).toEqual({
        statusCode: StatusCodes.NOT_FOUND,
        isBase64Encoded: false,
        headers: errorHeaders,
        body: JSON.stringify({
          status: StatusCodes.NOT_FOUND,
          code: "NoSuchKey",
          message: "The image does not exist or the request may not be base64 encoded properly.",
        }),
      });
    });

    it("should return a valid JPEG with no edits as image/jpeg", async () => {
      // Arrange
      const jpeg = fs.readFileSync("./test/image/1x1.jpg");
      mockS3Commands.getObject.mockResolvedValueOnce({
        Body: { transformToByteArray: async () => new Uint8Array(jpeg) },
        ContentType: "application/octet-stream",
      });

      // Act
      const result = await handler({ path: `/${encode({ bucket: "source-bucket", key: "a/logo.jpg" })}` });

      // Assert
      expect(mockS3Commands.getObject).toHaveBeenCalledWith({ Bucket: "source-bucket", Key: "a/logo.jpg" });
      expect(result).toMatchObject({
        statusCode: StatusCodes.OK,
        isBase64Encoded: true,
        headers: expect.objectContaining({ "Content-Type": "image/jpeg" }),
        body: jpeg.toString("base64"),
      });
    });

    it("should return 400 and not call S3 for a key with a NUL character", async () => {
      // Act
      const result = await handler({ path: `/${encode({ bucket: "source-bucket", key: "a.csv\u0000.png" })}` });

      // Assert
      expect(mockS3Commands.getObject).not.toHaveBeenCalled();
      expect(result).toMatchObject({ statusCode: StatusCodes.BAD_REQUEST });
    });

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    const svgCsp = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    const mockObject = (body: Buffer, contentType?: string) =>
      mockS3Commands.getObject.mockResolvedValueOnce({
        Body: { transformToByteArray: async () => new Uint8Array(body) },
        ContentType: contentType,
      });
    const request = async (body: object) =>
      (await handler({ path: `/${encode(body)}` })) as ImageHandlerExecutionResult;

    it.each(["application/octet-stream", "image/svg+xml"])(
      "should return an SVG with no edits (S3 type %s) as image/svg+xml with security headers",
      async (contentType) => {
        // Arrange
        mockObject(svg, contentType);

        // Act
        const result = await request({ bucket: "source-bucket", key: "a/logo.svg" });

        // Assert
        expect(result).toMatchObject({
          statusCode: StatusCodes.OK,
          isBase64Encoded: true,
          body: svg.toString("base64"),
        });
        expect(result.headers).toMatchObject({
          "Content-Type": "image/svg+xml",
          "Content-Security-Policy": svgCsp,
          "X-Content-Type-Options": "nosniff",
        });
      }
    );

    it("should not let request headers override the security headers", async () => {
      // Arrange
      mockObject(svg, "image/svg+xml");
      const body = {
        bucket: "source-bucket",
        key: "a/logo.svg",
        headers: { "Content-Security-Policy": "default-src *", "X-Content-Type-Options": "none" },
      };

      // Act
      const result = await request(body);

      // Assert
      expect(result.statusCode).toEqual(StatusCodes.OK);
      expect(result.headers["Content-Security-Policy"]).toEqual(svgCsp);
      expect(result.headers["X-Content-Type-Options"]).toEqual("nosniff");
    });

    it("should not set a Content-Security-Policy on a raster image", async () => {
      // Arrange
      mockObject(fs.readFileSync("./test/image/1x1.jpg"), "image/jpeg");

      // Act
      const result = await request({ bucket: "source-bucket", key: "a/logo.jpg" });

      // Assert
      expect(result.headers["X-Content-Type-Options"]).toEqual("nosniff");
      expect(result.headers["Content-Security-Policy"]).toBeUndefined();
    });

    it.each([
      ["a CSV body behind a .png key with S3 type image/png", "a/report.png", Buffer.from("a,b\n1,2\n"), "image/png"],
      ["an SVG body behind a .png key with S3 type image/svg+xml", "a/logo.png", svg, "image/svg+xml"],
    ])("should return 404 for %s", async (_name, key, body, contentType) => {
      // Arrange
      mockObject(body as Buffer, contentType as string);

      // Act
      const result = await request({ bucket: "source-bucket", key });

      // Assert
      expect(result.statusCode).toEqual(StatusCodes.NOT_FOUND);
      expect(JSON.parse(result.body as string).code).toEqual("NoSuchKey");
    });

    it("should return JPEG bytes behind a .jpg key with S3 type image/png as image/jpeg", async () => {
      // Arrange
      const jpeg = fs.readFileSync("./test/image/1x1.jpg");
      mockObject(jpeg, "image/png");

      // Act
      const result = await request({ bucket: "source-bucket", key: "a/logo.jpg" });

      // Assert
      expect(result.statusCode).toEqual(StatusCodes.OK);
      expect(result.headers["Content-Type"]).toEqual("image/jpeg");
    });
  });

  function setupObjectLambdaB64EncodedTest(eventObject: Object): S3GetObjectEvent {
    process.env.ENABLE_S3_OBJECT_LAMBDA = "Yes";
    mockS3Commands.getObject.mockResolvedValueOnce({ Body: mockImageBody, ContentType: "image/jpeg" });

    const encStr = Buffer.from(JSON.stringify(eventObject)).toString("base64");

    mockS3Commands.writeGetObjectResponse.mockResolvedValue({ status: 200, Body: undefined });
    mockContext.getRemainingTimeInMillis.mockImplementationOnce(() => 60000);
    return {
      getObjectContext: {
        outputRoute: "testOutputRoute",
        outputToken: "testOutputToken",
      },
      userRequest: {
        url: `example.com/image/${encStr}`,
        headers: { Host: "example.com" },
      },
    };
  }
});
